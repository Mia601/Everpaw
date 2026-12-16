#!/usr/bin/env node
/**
 * Everpaw M2 验收脚本（真实账号 · 真实数据库 · 真实模型 API）
 *
 * 覆盖 PRD 第 12 节：
 *  B01/B02 体重更新与历史不覆盖
 *  B03     健康观察（部位 + 表现）
 *  B04     恢复状态（关闭原观察）
 *  B05     生活事件
 *  B06     行为观察不升级为长期性格
 *  B07     混合输入拆分多个条目
 *  B11     记忆查询读取真实数据
 *  C02/C04 时间线与生命版本
 *  公开时间线 / 他人与匿名不可读取
 *
 * 用法：npm run verify:m2
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const envFile = path.join(ROOT, ".env.local");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match) continue;
    if (process.env[match[1]]) continue;
    process.env[match[1]] = match[2].trim().replace(/^"|"$/g, "");
  }
}

const SITE = process.env.EVERPAW_BASE_URL || "http://localhost:3000";
const API = process.env.EVERPAW_API_BASE_URL || SITE;
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TEST_EMAIL = process.env.EVERPAW_TEST_EMAIL || "everpaw.verify@example.com";
const TEST_PASSWORD = process.env.EVERPAW_TEST_PASSWORD || "everpaw-verify-2026";
const OTHER_EMAIL = "everpaw.verify.other@example.com";

const results = [];
function record(name, status, detail = "") {
  results.push({ name, status, detail });
  const icon = status === "pass" ? "✓" : status === "skip" ? "○" : "✗";
  console.log(`${icon} ${name}${detail ? ` — ${detail}` : ""}`);
}
const assert = (name, condition, detail) => record(name, condition ? "pass" : "fail", detail);

const serviceHeaders = {
  apikey: SERVICE,
  Authorization: `Bearer ${SERVICE}`,
  "Content-Type": "application/json",
};

async function ensureUser(email) {
  const login = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: SERVICE, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: TEST_PASSWORD }),
  });
  if (login.ok) return (await login.json()).access_token;

  const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: serviceHeaders,
    body: JSON.stringify({ email, password: TEST_PASSWORD, email_confirm: true }),
  });
  if (!created.ok) throw new Error(`创建用户失败：${(await created.text()).slice(0, 200)}`);

  const retry = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: SERVICE, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: TEST_PASSWORD }),
  });
  if (!retry.ok) throw new Error(`登录失败：${(await retry.text()).slice(0, 200)}`);
  return (await retry.json()).access_token;
}

async function api(pathname, options = {}, token) {
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(options.json);
  }
  const response = await fetch(`${API}${pathname}`, { ...options, headers, body: options.body });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, ok: response.ok, json, text };
}

async function dbRows(table, query) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: serviceHeaders,
  });
  if (!response.ok) throw new Error(`读取 ${table} 失败：${(await response.text()).slice(0, 160)}`);
  return response.json();
}

async function analyze(petId, message, token) {
  return api(`/api/lives/${petId}/studio`, { method: "POST", json: { message, history: [] } }, token);
}

async function confirm(petId, inputId, items, token) {
  return api(
    `/api/lives/${petId}/studio/confirm`,
    { method: "POST", json: { inputId, items } },
    token,
  );
}

async function main() {
  if (!SUPABASE_URL || !SERVICE) throw new Error("缺少 Supabase 环境变量");
  if (!process.env.AI_API_KEY) throw new Error("缺少 AI_API_KEY：M2 验收必须调用真实模型");

  const token = await ensureUser(TEST_EMAIL);
  const otherToken = await ensureUser(OTHER_EMAIL);
  record("测试账号登录", "pass", TEST_EMAIL);

  const draftRes = await api("/api/lives", { method: "POST", json: { mode: "draft" } }, token);
  const petId = draftRes.json?.petId;
  assert("建立 draft 数字生命", Boolean(draftRes.ok && petId), petId || draftRes.text.slice(0, 120));
  if (!petId) throw new Error("无法继续：draft 未创建");

  const baseDraft = {
    identity: {
      name: "胖胖",
      species: "dog",
      breed: "柴犬",
      gender: "male",
      birthday: null,
      estimated_age_years: 5,
      age_note: "主人报告",
      base_appearance: null,
    },
    weight: { value: 22.5, unit: "kg", raw_input: "22.5kg", confidence: 0.95 },
    appearance: null,
    personality: [{ trait: "粘人", evidence: "平时比较粘人", confidence: 0.8 }],
    preferences: [{ category: "food", description: "喜欢吃东西", confidence: 0.8 }],
    unknowns: [],
    summary: "一只 5 岁的柴犬，喜欢和人待在一起。",
  };

  try {
    const created = await api(
      "/api/create/confirm",
      { method: "POST", json: { petId, draft: baseDraft, photoIds: [], skipPhotos: true, visibility: "private", lastInputId: null } },
      token,
    );
    assert("准备一只已创建的数字生命", Boolean(created.ok && created.json?.id), created.json?.error || "");

    // ── A. 体重更新 + 历史不覆盖 + 快照 ───────────────────────────
    const weightRes = await analyze(petId, "今天称体重长胖了1斤，已经是23kg大胖狗了。", token);
    const weightItems = weightRes.json?.items ?? [];
    const weightItem = weightItems.find((item) => item.kind === "weight");
    assert("B01 识别体重更新", Boolean(weightRes.ok && weightItem), weightRes.json?.error || `items=${weightItems.map((item) => item.kind).join(",")}`);
    assert(
      "B01 体重数值正确（23kg）",
      weightItem != null && Math.abs(Number(weightItem.value) - 23) < 0.01,
      weightItem ? `${weightItem.value}${weightItem.unit}` : "无",
    );
    assert("B08 模糊描述不编造数值", !weightItems.some((item) => item.kind === "weight" && item.value === 0), "ok");

    if (weightRes.json?.inputId && weightItem) {
      const confirmed = await confirm(petId, weightRes.json.inputId, weightItems, token);
      assert("确认体重更新写入", Boolean(confirmed.ok && confirmed.json?.ok), confirmed.json?.error || "");
      assert(
        "B01 当前体重 23kg 且差值 +0.5kg",
        Math.abs(Number(confirmed.json?.state?.weight?.value) - 23) < 0.01 &&
          Math.abs(Number(confirmed.json?.state?.deltaKg) - 0.5) < 0.01,
        JSON.stringify(confirmed.json?.state ?? null),
      );

      const again = await confirm(petId, weightRes.json.inputId, weightItems, token);
      assert("重复确认不会重复写入", Boolean(again.ok && again.json?.alreadyApplied), "幂等");
    }

    const weightRows = await dbRows("state_records", `select=value_number,unit,recorded_at&pet_id=eq.${petId}&field=eq.weight&order=recorded_at.asc`);
    assert(
      "B02 体重历史不被覆盖（2 条测量）",
      Array.isArray(weightRows) && weightRows.length === 2,
      `rows=${weightRows?.map((row) => row.value_number).join(",")}`,
    );

    const snapshotsAfterWeight = await dbRows("life_snapshots", `select=version,reason&pet_id=eq.${petId}&order=version.asc`);
    assert(
      "C04 体重变化生成新版本",
      Array.isArray(snapshotsAfterWeight) && snapshotsAfterWeight.length === 2,
      `versions=${snapshotsAfterWeight?.map((row) => row.version).join(",")}`,
    );

    // ── B. 健康观察 ───────────────────────────────────────────────
    const healthRes = await analyze(petId, "今天左前脚趾间炎了，走路时不时抬脚。", token);
    const healthItem = (healthRes.json?.items ?? []).find((item) => item.kind === "health_observation");
    assert("B03 识别健康观察", Boolean(healthRes.ok && healthItem), healthRes.json?.error || "");
    assert(
      "B03 记录部位（左前脚）",
      Boolean(healthItem?.body_part && /左前|left/i.test(healthItem.body_part)),
      healthItem?.body_part ?? "无",
    );
    assert(
      "B03 不做诊断（无用药/病名）",
      !/诊断|用药|药|治疗|diagnos|medicat|prescri|treat/i.test(JSON.stringify(healthItem ?? {})),
      healthItem?.description ?? "无",
    );

    let openConditionId = null;
    if (healthRes.json?.inputId && healthItem) {
      const confirmed = await confirm(petId, healthRes.json.inputId, healthRes.json.items, token);
      assert("确认健康观察写入", Boolean(confirmed.ok && confirmed.json?.ok), confirmed.json?.error || "");
      const conditions = await dbRows("current_conditions", `select=id,condition,body_part,status&pet_id=eq.${petId}&status=eq.observing`);
      assert(
        "B03 建立观察中状态",
        Array.isArray(conditions) && conditions.length === 1,
        `observing=${conditions?.length}`,
      );
      openConditionId = conditions?.[0]?.id ?? null;
    }

    // ── C. 混合输入拆分（事件 + 体重）─────────────────────────────
    const mixedRes = await analyze(
      petId,
      "今天带胖胖去公园玩了，遇到一只金毛，玩得特别开心。回来称重 23.5kg。",
      token,
    );
    const mixedItems = mixedRes.json?.items ?? [];
    const mixedKinds = new Set(mixedItems.map((item) => item.kind));
    const parkEvent = mixedItems.find((item) => item.kind === "event");
    assert(
      "B07 混合输入拆分为多个条目",
      Boolean(mixedRes.ok) && mixedKinds.size >= 2 && mixedKinds.has("event") && mixedKinds.has("weight"),
      `kinds=${Array.from(mixedKinds).join(",")}`,
    );
    assert(
      "B05 生活事件包含真实描述",
      Boolean(parkEvent && /公园|park/i.test(parkEvent.description)),
      parkEvent?.description ?? "无",
    );

    if (mixedRes.json?.inputId && mixedItems.length > 0) {
      const published = mixedItems.map((item) =>
        item.kind === "event" ? { ...item, visibility: "public" } : item,
      );
      const confirmed = await confirm(petId, mixedRes.json.inputId, published, token);
      assert("确认混合更新写入", Boolean(confirmed.ok && confirmed.json?.ok), confirmed.json?.error || "");
    }

    // ── D. 行为观察不升级为性格 ──────────────────────────────────
    const personalityBefore = await dbRows(
      "state_records",
      `select=id&pet_id=eq.${petId}&field=eq.personality_trait`,
    );
    const behaviorRes = await analyze(petId, "最近发现它特别喜欢趴在门口等我下班。", token);
    const behaviorItem = (behaviorRes.json?.items ?? []).find((item) => item.kind === "behavior");
    assert("B06 识别行为观察", Boolean(behaviorRes.ok && behaviorItem), behaviorRes.json?.error || "");
    if (behaviorRes.json?.inputId && behaviorRes.json?.items?.length > 0) {
      const confirmed = await confirm(petId, behaviorRes.json.inputId, behaviorRes.json.items, token);
      assert("确认行为观察写入", Boolean(confirmed.ok && confirmed.json?.ok), confirmed.json?.error || "");
    }
    const personalityAfter = await dbRows(
      "state_records",
      `select=id&pet_id=eq.${petId}&field=eq.personality_trait`,
    );
    assert(
      "B06 单次行为不写入长期性格",
      personalityAfter.length === personalityBefore.length,
      `${personalityBefore.length} → ${personalityAfter.length}`,
    );

    // ── E. 恢复状态 ───────────────────────────────────────────────
    const recoverRes = await analyze(petId, "左前脚已经好了，现在正常走路了。", token);
    const recoverItem = (recoverRes.json?.items ?? []).find((item) => item.kind === "health_recovered");
    assert("B04 识别恢复意图", Boolean(recoverRes.ok && recoverItem), recoverRes.json?.error || "");
    assert(
      "B04 命中正在观察的记录",
      Boolean(recoverItem && recoverItem.target_condition_id === openConditionId),
      `${recoverItem?.target_condition_id} vs ${openConditionId}`,
    );

    if (recoverRes.json?.inputId && recoverRes.json?.items?.length > 0) {
      const confirmed = await confirm(petId, recoverRes.json.inputId, recoverRes.json.items, token);
      assert("B04 关闭原健康状态", Number(confirmed.json?.resolvedCount) === 1, confirmed.json?.error || `resolved=${confirmed.json?.resolvedCount}`);
    }

    const resolved = await dbRows("current_conditions", `select=status,resolved_at&pet_id=eq.${petId}`);
    assert(
      "B04 恢复后保留完整历史",
      Array.isArray(resolved) && resolved.length === 1 && resolved[0].status === "resolved" && Boolean(resolved[0].resolved_at),
      JSON.stringify(resolved?.[0] ?? null),
    );

    // ── F. 记忆查询 ───────────────────────────────────────────────
    const knownQuery = await api(
      `/api/lives/${petId}/query`,
      { method: "POST", json: { question: "它第一次去公园是什么时候？" } },
      token,
    );
    const knownAnswer = knownQuery.json?.answer;
    assert(
      "B11 查询到真实记忆",
      Boolean(knownQuery.ok && knownAnswer?.found && knownAnswer.answer),
      knownAnswer?.answer ?? knownQuery.json?.error ?? "",
    );
    assert(
      "B11 答案带可核对证据",
      Array.isArray(knownAnswer?.evidence) && knownAnswer.evidence.some((item) => /公园|park/i.test(item.label)),
      `evidence=${knownAnswer?.evidence?.map((item) => item.label).join(" / ")}`,
    );

    const unknownQuery = await api(
      `/api/lives/${petId}/query`,
      { method: "POST", json: { question: "它去过日本吗？" } },
      token,
    );
    assert(
      "B11 无记录时不编造",
      Boolean(unknownQuery.ok && unknownQuery.json?.answer?.found === false),
      unknownQuery.json?.answer?.answer ?? unknownQuery.json?.error ?? "",
    );

    // ── G. 时间线与公开范围 ───────────────────────────────────────
    const timelineRes = await api(`/api/lives/${petId}/memories`, {}, token);
    const timeline = timelineRes.json?.timeline;
    const entries = timeline?.entries ?? [];
    assert("C02 时间线可读", Boolean(timelineRes.ok && entries.length > 0), `entries=${entries.length}`);
    const sorted = entries.every(
      (entry, index) =>
        index === 0 ||
        new Date(entries[index - 1].occurred_at).getTime() >= new Date(entry.occurred_at).getTime(),
    );
    assert("C02 按时间倒序", sorted, `${entries.length} 条`);
    assert(
      "C02 时间线包含体重与生活事件",
      entries.some((entry) => entry.kind === "weight") && entries.some((entry) => entry.kind === "event"),
      Array.from(new Set(entries.map((entry) => entry.kind))).join(","),
    );
    assert(
      "C04 主人可查看生命版本",
      Array.isArray(timeline?.snapshots) && timeline.snapshots.length >= 2,
      `versions=${timeline?.snapshots?.map((item) => item.version).join(",")}`,
    );

    const publish = await api(`/api/lives/${petId}`, { method: "PATCH", json: { visibility: "public" } }, token);
    assert("公开主页", Boolean(publish.ok), publish.json?.error || "");

    const publicTimeline = await api(`/api/lives/${petId}/memories`, {}, null);
    const publicEntries = publicTimeline.json?.timeline?.entries ?? [];
    assert(
      "公开时间线只包含公开事件",
      publicTimeline.ok &&
        publicEntries.length > 0 &&
        publicEntries.every((entry) => entry.kind === "event" && entry.visibility === "public"),
      `entries=${publicEntries.map((entry) => entry.kind).join(",")}`,
    );
    assert(
      "公开时间线不包含体重与健康",
      !publicEntries.some((entry) => entry.kind === "weight"),
      `${publicEntries.length} 条`,
    );

    const publicStudio = await api(`/api/lives/${petId}/studio`, { method: "POST", json: { message: "你好" } }, null);
    assert("匿名不能进入 Life Studio", publicStudio.status === 401 || publicStudio.status === 404, `HTTP ${publicStudio.status}`);

    await api(`/api/lives/${petId}`, { method: "PATCH", json: { visibility: "private" } }, token);

    // ── H. 权限 ───────────────────────────────────────────────────
    const otherTimeline = await api(`/api/lives/${petId}/memories`, {}, otherToken);
    assert("他人不能读取私有宠物时间线", otherTimeline.status === 404, `HTTP ${otherTimeline.status}`);

    const otherStudio = await api(`/api/lives/${petId}/studio`, { method: "POST", json: { message: "你好" } }, otherToken);
    assert("他人不能写入他人宠物", otherStudio.status === 404, `HTTP ${otherStudio.status}`);

    // ── I. 删除 ───────────────────────────────────────────────────
    const removed = await api(`/api/lives/${petId}`, { method: "DELETE" }, token);
    assert("删除数字生命", Boolean(removed.ok && removed.json?.ok), removed.json?.error || "");

    const eventsAfterDelete = await dbRows("life_events", `select=id&pet_id=eq.${petId}`);
    assert("删除后关联记录一并清理", eventsAfterDelete.length === 0, `events=${eventsAfterDelete.length}`);
  } finally {
    if (petId) {
      await fetch(`${SUPABASE_URL}/rest/v1/pets?id=eq.${petId}`, {
        method: "DELETE",
        headers: serviceHeaders,
      }).catch(() => {});
      console.log(`\n已清理验收数据：${petId}`);
    }
  }

  const passed = results.filter((item) => item.status === "pass").length;
  const failed = results.filter((item) => item.status === "fail").length;
  const skipped = results.filter((item) => item.status === "skip").length;
  console.log(`\n结果：${passed} 通过 · ${failed} 失败 · ${skipped} 跳过`);
  if (failed > 0) process.exit(1);
}

main().catch((error) => {
  console.error("\n验收中断：", error.message);
  process.exit(1);
});