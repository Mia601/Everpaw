#!/usr/bin/env node
/**
 * Everpaw M4-A 验收脚本（真实账号 · 真实数据库 · 真实模型 API）
 *
 * 覆盖 Phase 1 验收标准：
 *  A. 未确认的输入在业务表零写入
 *  B. 刷新后仍能恢复同一份待确认预览
 *  C. 逐条决定：接受写入 / 拒绝丢弃 / 稍后再说保留成下一次待确认
 *  D. 每条新记忆都能通过 source_input_id 找到原始文字
 *  E. 体重连续记录不被覆盖
 *  F. 单条记忆：标记里程碑、单独公开、删除
 *  G. 权限：他人不能修改他人记忆
 *
 * 用法：npm run verify:m4a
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

async function counts(petId) {
  const [events, weights, conditions] = await Promise.all([
    dbRows("life_events", `select=id&pet_id=eq.${petId}`),
    dbRows("state_records", `select=id&pet_id=eq.${petId}&field=eq.weight`),
    dbRows("current_conditions", `select=id&pet_id=eq.${petId}`),
  ]);
  return { events: events.length, weights: weights.length, conditions: conditions.length };
}

async function analyze(petId, message, token) {
  return api(`/api/lives/${petId}/studio`, { method: "POST", json: { message, history: [] } }, token);
}

async function pending(petId, token) {
  const res = await api(`/api/lives/${petId}/studio/pending`, {}, token);
  return { res, pending: res.json?.pending ?? null };
}

async function confirm(petId, body, token) {
  return api(`/api/lives/${petId}/studio/confirm`, { method: "POST", json: body }, token);
}

async function main() {
  if (!SUPABASE_URL || !SERVICE) throw new Error("缺少 Supabase 环境变量");
  if (!process.env.AI_API_KEY) throw new Error("缺少 AI_API_KEY：M4-A 验收必须调用真实模型");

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
      age_note: null,
      base_appearance: null,
    },
    weight: { value: 23, unit: "kg", raw_input: "23kg", confidence: 0.95 },
    appearance: null,
    personality: [],
    preferences: [],
    unknowns: [],
    summary: "一只喜欢出门的柴犬。",
  };

  try {
    const created = await api(
      "/api/create/confirm",
      {
        method: "POST",
        json: {
          petId,
          draft: baseDraft,
          photoIds: [],
          skipPhotos: true,
          visibility: "private",
          lastInputId: null,
        },
      },
      token,
    );
    assert("准备一只已创建的数字生命", Boolean(created.ok && created.json?.id), created.json?.error || "");

    const before = await counts(petId);

    // ── A. 未确认零写入 + B. 恢复预览 ────────────────────────────
    const mixedMessage = "今天带胖胖去公园跑了很久，回来称重 24kg，左前脚有点发红。";
    const mixed = await analyze(petId, mixedMessage, token);
    const items = mixed.json?.items ?? [];
    assert(
      "A 识别出多个独立条目",
      Boolean(mixed.ok) && items.length >= 2,
      `kinds=${items.map((item) => item.kind).join(",")}`,
    );

    const afterAnalyze = await counts(petId);
    assert(
      "A 未确认时业务表零写入",
      afterAnalyze.events === before.events &&
        afterAnalyze.weights === before.weights &&
        afterAnalyze.conditions === before.conditions,
      `events ${before.events}→${afterAnalyze.events} · weights ${before.weights}→${afterAnalyze.weights}`,
    );

    const restored = await pending(petId, token);
    assert(
      "B 刷新后还能取回同一份待确认预览",
      Boolean(restored.res.ok) &&
        restored.pending?.inputId === mixed.json?.inputId &&
        (restored.pending?.items?.length ?? 0) === items.length,
      `pending=${restored.pending?.items?.length ?? 0} · items=${items.length}`,
    );
    assert(
      "B 预览保留原始文字",
      restored.pending?.rawText === mixedMessage,
      restored.pending?.rawText ?? "null",
    );

    // ── C. 逐条决定：接受事件、体重稍后再说、其余拒绝 ─────────────
    const eventItem = items.find((item) => item.kind === "event");
    const weightItem = items.find((item) => item.kind === "weight");
    const otherItems = items.filter((item) => item.id !== eventItem?.id && item.id !== weightItem?.id);

    assert("C 本次输入包含生活事件与体重", Boolean(eventItem && weightItem), `event=${Boolean(eventItem)} weight=${Boolean(weightItem)}`);

    if (mixed.json?.inputId && eventItem && weightItem) {
      const decided = await confirm(
        petId,
        {
          inputId: mixed.json.inputId,
          items: [eventItem],
          skippedItemIds: [weightItem.id],
          rejectedItemIds: otherItems.map((item) => item.id),
        },
        token,
      );
      assert("C 只写入被接受的条目", Boolean(decided.ok && decided.json?.ok), decided.json?.error || "");
      assert(
        "C 返回写入 / 稍后 / 拒绝数量",
        decided.json?.written === 1 && decided.json?.skipped === 1,
        `written=${decided.json?.written} skipped=${decided.json?.skipped} rejected=${decided.json?.rejected}`,
      );

      const afterAccept = await counts(petId);
      assert(
        "C 只接受事件时体重与健康不写入",
        afterAccept.events === before.events + 1 &&
          afterAccept.weights === before.weights &&
          afterAccept.conditions === before.conditions,
        `events=${afterAccept.events} weights=${afterAccept.weights} conditions=${afterAccept.conditions}`,
      );

      const carried = await pending(petId, token);
      assert(
        "C 稍后再说保留成新的待确认输入",
        Boolean(carried.pending) &&
          carried.pending.inputId !== mixed.json.inputId &&
          (carried.pending.items ?? []).some((item) => item.kind === "weight"),
        carried.pending ? `kinds=${carried.pending.items.map((item) => item.kind).join(",")}` : "none",
      );

      // ── D. 溯源 ────────────────────────────────────────────────
      const eventRows = await dbRows(
        "life_events",
        `select=id,description,source_input_id&pet_id=eq.${petId}&source_input_id=eq.${mixed.json.inputId}`,
      );
      assert(
        "D 新记忆带 source_input_id",
        Array.isArray(eventRows) && eventRows.length >= 1,
        `rows=${eventRows?.length ?? 0}`,
      );
      const inputRow = await dbRows(
        "life_inputs",
        `select=id,raw_text&id=eq.${mixed.json.inputId}`,
      );
      assert(
        "D 原始输入可按 id 取回",
        inputRow?.[0]?.raw_text === mixedMessage,
        inputRow?.[0]?.raw_text ?? "null",
      );

      const timelineRes = await api(`/api/lives/${petId}/memories`, {}, token);
      const entries = timelineRes.json?.timeline?.entries ?? [];
      const newestEvent = entries.find((entry) => entry.kind === "event");
      assert(
        "D 时间线展示原始输入",
        Boolean(newestEvent?.source_text) && newestEvent?.source_input_id === mixed.json.inputId,
        newestEvent?.source_text ?? "null",
      );

      // ── 继续确认稍后再说的一条：体重 ─────────────────────────
      if (carried.pending) {
        const weightAccepted = await confirm(
          petId,
          { inputId: carried.pending.inputId, items: carried.pending.items },
          token,
        );
        assert(
          "C 确认保留的体重条目",
          Boolean(weightAccepted.ok && weightAccepted.json?.ok && weightAccepted.json?.written === 1),
          weightAccepted.json?.error || `written=${weightAccepted.json?.written}`,
        );

        const weightRows = await dbRows(
          "state_records",
          `select=value_number,unit&pet_id=eq.${petId}&field=eq.weight&order=recorded_at.asc`,
        );
        assert(
          "E 体重历史追加而不覆盖",
          weightRows.length === before.weights + 1,
          `rows=${weightRows.map((row) => row.value_number).join(",")}`,
        );
      }

      // ── 再来一次体重：3 条真实测量全部保留 ────────────────────
      const third = await analyze(petId, "今天又称了一下，24.5kg。", token);
      const thirdWeight = (third.json?.items ?? []).find((item) => item.kind === "weight");
      if (third.json?.inputId && thirdWeight) {
        await confirm(petId, { inputId: third.json.inputId, items: [thirdWeight] }, token);
      }
      const weightRows = await dbRows(
        "state_records",
        `select=value_number&pet_id=eq.${petId}&field=eq.weight&order=recorded_at.asc`,
      );
      assert("E 3 次测量全部保留", weightRows.length === 3, `rows=${weightRows.map((row) => row.value_number).join(",")}`);

      // ── F. 单条记忆：里程碑 / 公开 / 删除 ──────────────────────
      const memoryId = newestEvent?.id?.replace("event:", "") ?? null;
      if (memoryId) {
        const hidden = await api(
          `/api/lives/${petId}/memories/${memoryId}`,
          { method: "PATCH", json: { visibility: "private" } },
          token,
        );
        assert("F 单条记忆可单独收回", Boolean(hidden.ok && hidden.json?.ok), hidden.json?.error || "");

        const featured = await api(
          `/api/lives/${petId}/memories/${memoryId}`,
          { method: "PATCH", json: { is_featured: true } },
          token,
        );
        assert("F 标记为重要生命事件", Boolean(featured.ok && featured.json?.ok), featured.json?.error || "");

        const detail = await api(`/api/lives/${petId}`, {}, token);
        assert(
          "F 主页里程碑包含该记忆",
          (detail.json?.life?.milestones ?? []).some((item) => item.id === memoryId),
          `milestones=${(detail.json?.life?.milestones ?? []).length}`,
        );
        assert(
          "F 主人主页能看到含私密的最近记忆",
          (detail.json?.life?.moments ?? []).some((item) => item.id === memoryId),
          `moments=${(detail.json?.life?.moments ?? []).length}`,
        );

        const shared = await api(
          `/api/lives/${petId}/memories/${memoryId}`,
          { method: "PATCH", json: { visibility: "public" } },
          token,
        );
        assert("F 单条记忆可单独公开", Boolean(shared.ok && shared.json?.ok), shared.json?.error || "");

        await api(`/api/lives/${petId}`, { method: "PATCH", json: { visibility: "public" } }, token);
        const publicDetail = await api(`/api/lives/${petId}`, {}, null);
        const publicMoment = (publicDetail.json?.life?.moments ?? []).find((item) => item.id === memoryId);
        assert("F 访客能看到公开的那一条", Boolean(publicMoment), `moments=${(publicDetail.json?.life?.moments ?? []).length}`);
        assert("F 访客看不到原始输入", publicMoment?.source_text == null, String(publicMoment?.source_text ?? "null"));
        await api(`/api/lives/${petId}`, { method: "PATCH", json: { visibility: "private" } }, token);

        const otherEdit = await api(
          `/api/lives/${petId}/memories/${memoryId}`,
          { method: "PATCH", json: { visibility: "private" } },
          otherToken,
        );
        assert("G 他人不能修改他人记忆", otherEdit.status === 404, `HTTP ${otherEdit.status}`);

        const removed = await api(`/api/lives/${petId}/memories/${memoryId}`, { method: "DELETE" }, token);
        assert("F 删除单条记忆", Boolean(removed.ok && removed.json?.ok), removed.json?.error || "");
        const afterDelete = await counts(petId);
        assert(
          "F 删除只影响这一条",
          afterDelete.events === afterAccept.events - 1 && afterDelete.weights === 3,
          `events=${afterDelete.events} weights=${afterDelete.weights}`,
        );
      }

      // ── 恢复预览在全部处理后清空 ──────────────────────────────
      const finalPending = await pending(petId, token);
      assert("B 全部确认后不再有待确认预览", finalPending.pending === null, JSON.stringify(finalPending.pending));
    }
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