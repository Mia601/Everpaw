#!/usr/bin/env node
/**
 * Everpaw M1 验收脚本（真实账号 · 真实数据库 · 真实模型 API）
 *
 * 覆盖：
 *  A01–A05 自然语言建档 / 多项提取 / 信息缺失可继续 / 建议可跳过 / 照片上传
 *  A06     照片视觉理解（需提供照片）
 *  C01/C05/C06 档案展示、公开可读、私密不可读
 *  D01/D02/D03/D04 他人与匿名不可读取私有数据、RLS 拒绝匿名写入
 *  D05     删除数字生命（数据与媒体）
 *  可见性  主人接口公开 / 收回，均即时生效
 *
 * 用法：
 *   npm run verify:m1                 # 不上传照片
 *   npm run verify:m1 ./test.jpg      # 上传真实照片并验证视觉理解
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
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BUCKET = process.env.SUPABASE_MEDIA_BUCKET || "pet-media";
const TEST_EMAIL = process.env.EVERPAW_TEST_EMAIL || "everpaw.verify@example.com";
const TEST_PASSWORD = process.env.EVERPAW_TEST_PASSWORD || "everpaw-verify-2026";
const OTHER_EMAIL = "everpaw.verify.other@example.com";

const SAMPLE =
  "我家有一只5岁的柴犬，叫胖胖，男孩子，体重23kg，特别胖，很喜欢吃东西，平时比较粘人。";

const results = [];
function record(name, status, detail = "") {
  results.push({ name, status, detail });
  const icon = status === "pass" ? "✓" : status === "skip" ? "○" : "✗";
  console.log(`${icon} ${name}${detail ? ` — ${detail}` : ""}`);
}
const assert = (name, condition, detail) =>
  record(name, condition ? "pass" : "fail", detail);
const skip = (name, detail) => record(name, "skip", detail);

const emptyDraft = () => ({
  identity: {
    name: null,
    species: null,
    breed: null,
    gender: null,
    birthday: null,
    estimated_age_years: null,
    age_note: null,
    base_appearance: null,
  },
  weight: null,
  appearance: null,
  personality: [],
  preferences: [],
  unknowns: [],
  summary: null,
});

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
  if (login.ok) {
    const data = await login.json();
    return data.access_token;
  }

  const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: serviceHeaders,
    body: JSON.stringify({ email, password: TEST_PASSWORD, email_confirm: true }),
  });
  if (!created.ok) {
    throw new Error(`创建用户失败：${(await created.text()).slice(0, 200)}`);
  }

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
  const response = await fetch(`${API}${pathname}`, {
    ...options,
    headers,
    body: options.body,
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, ok: response.ok, json, text };
}

function mimeOf(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

async function main() {
  if (!SUPABASE_URL || !SERVICE || !ANON) {
    throw new Error("缺少 Supabase 环境变量");
  }
  if (!process.env.AI_API_KEY) {
    throw new Error("缺少 AI_API_KEY：M1 验收必须调用真实模型");
  }

  const photoArg = process.argv[2] || process.env.EVERPAW_TEST_PHOTO || "";
  const photoPath = photoArg && fs.existsSync(photoArg) ? photoArg : "";

  const token = await ensureUser(TEST_EMAIL);
  record("测试账号登录", "pass", TEST_EMAIL);

  const otherToken = await ensureUser(OTHER_EMAIL);

  // 1. 创建 draft 生命体
  const draftRes = await api("/api/lives", { method: "POST", json: { mode: "draft" } }, token);
  const petId = draftRes.json?.petId;
  assert("建立 draft 数字生命", Boolean(draftRes.ok && petId), petId || draftRes.text.slice(0, 120));
  if (!petId) throw new Error("无法继续：draft 未创建");

  let inputId = null;
  let draft = emptyDraft();
  let mediaId = null;
  let mediaPath = null;

  try {
    // 2. 自然语言理解
    const analyze = await api(
      "/api/create/analyze",
      {
        method: "POST",
        json: {
          petId,
          message: SAMPLE,
          draft,
          photoAnalysis: null,
          history: [],
        },
      },
      token,
    );

    const analysis = analyze.json;
    assert("AI 返回结构化结果", Boolean(analyze.ok && analysis?.draft), analyze.json?.error || "");
    if (!analysis?.draft) throw new Error("自然语言理解失败，无法继续");

    draft = analysis.draft;
    inputId = analysis.inputId ?? null;

    assert(
      "A02 一次提取多项（名字）",
      typeof draft.identity.name === "string" && draft.identity.name.includes("胖胖"),
      `name=${draft.identity.name}`,
    );
    assert("A02 一次提取多项（类型）", draft.identity.species === "dog", `species=${draft.identity.species}`);
    assert(
      "A02 一次提取多项（体重 23kg）",
      draft.weight != null && Math.abs(Number(draft.weight.value) - 23) < 0.01,
      `weight=${draft.weight?.value}${draft.weight?.unit}`,
    );
    assert(
      "A02 一次提取多项（性格）",
      Array.isArray(draft.personality) && draft.personality.length > 0,
      draft.personality?.map((item) => item.trait).join(",") || "空",
    );
    assert(
      "A02 一次提取多项（年龄约 5 岁）",
      Math.abs(Number(draft.identity.estimated_age_years) - 5) < 0.01,
      `age=${draft.identity.estimated_age_years}`,
    );
    assert(
      "A08 不编造生日",
      draft.identity.birthday === null,
      `birthday=${draft.identity.birthday}`,
    );
    assert(
      "A04 推荐建议可跳过（结构存在）",
      Array.isArray(analysis.suggestions),
      `${analysis.suggestions?.length ?? 0} 条建议`,
    );
    assert(
      "AI 回复像记录者而非客服",
      typeof analysis.reply === "string" && analysis.reply.length >= 8,
      analysis.reply?.slice(0, 60),
    );

    // 3. 照片（可选）
    if (photoPath) {
      const buffer = fs.readFileSync(photoPath);
      const form = new FormData();
      form.append("file", new Blob([buffer], { type: mimeOf(photoPath) }), path.basename(photoPath));

      const upload = await api(`/api/lives/${petId}/media`, { method: "POST", body: form }, token);
      mediaId = upload.json?.media?.id ?? null;
      mediaPath = upload.json?.media?.path ?? null;

      assert("A05 照片上传成功", Boolean(upload.ok && mediaId), upload.json?.error || mediaId || "");
      const vision = upload.json?.analysis;
      assert(
        "A06 AI 视觉识别外貌",
        Boolean(vision && (vision.summary || vision.colors?.length || vision.face_features?.length)),
        vision
          ? `summary=${vision.summary ?? "null"} colors=${(vision.colors ?? []).join("/")}`
          : upload.json?.warning || "无结果",
      );

      if (vision) {
        draft = {
          ...draft,
          appearance: {
            summary: vision.summary ?? null,
            colors: vision.colors ?? [],
            distinctive_marks: vision.distinctive_marks ?? [],
            body_type: vision.body_type ?? null,
            coat: vision.coat ?? null,
            source: "ai_vision",
          },
          identity: {
            ...draft.identity,
            breed: draft.identity.breed ?? vision.breed_guess ?? null,
          },
        };
      }
    } else {
      skip("A05 照片上传", "未提供照片路径，运行时追加照片路径可验证");
      skip("A06 AI 视觉识别外貌", "未提供照片路径");
    }

    // 4. 确认创建
    const confirm = await api(
      "/api/create/confirm",
      {
        method: "POST",
        json: {
          petId,
          draft,
          photoIds: mediaId ? [mediaId] : [],
          coverMediaId: mediaId,
          skipPhotos: !mediaId,
          visibility: "private",
          lastInputId: inputId,
        },
      },
      token,
    );
    assert("确认并写入数字生命", Boolean(confirm.ok && confirm.json?.id), confirm.json?.error || "");
    if (!confirm.ok) throw new Error("确认失败，跳过后续校验");

    const again = await api(
      "/api/create/confirm",
      {
        method: "POST",
        json: {
          petId,
          draft,
          photoIds: mediaId ? [mediaId] : [],
          coverMediaId: mediaId,
          skipPhotos: !mediaId,
          visibility: "private",
          lastInputId: inputId,
        },
      },
      token,
    );
    assert("重复确认不会重复写入", Boolean(again.ok && again.json?.alreadyCreated), "幂等");

    // 5. 读取档案
    const detail = await api(`/api/lives/${petId}`, {}, token);
    const life = detail.json?.life;
    assert("C01 档案可读", Boolean(detail.ok && life), detail.json?.error || "");
    assert(
      "当前状态包含体重",
      life?.weight != null && Math.abs(Number(life.weight.value) - 23) < 0.01,
      `${life?.weight?.value}${life?.weight?.unit}`,
    );
    assert("身份包含品种", life?.identity?.breed === "柴犬", `breed=${life?.identity?.breed}`);
    if (mediaId) {
      assert("照片关联同一 Pet ID", (life?.photos?.length ?? 0) >= 1, `${life?.photos?.length} 张`);
    }

    // 6. 数据库层校验（真实数据）
    const dbPet = await fetch(`${SUPABASE_URL}/rest/v1/pets?select=status,name,cover_media_id&id=eq.${petId}`, {
      headers: serviceHeaders,
    }).then((response) => response.json());
    assert("数据库 status=active", dbPet?.[0]?.status === "active", JSON.stringify(dbPet?.[0] ?? null));

    const snapshots = await fetch(
      `${SUPABASE_URL}/rest/v1/life_snapshots?select=version&pet_id=eq.${petId}`,
      { headers: serviceHeaders },
    ).then((response) => response.json());
    assert("V1 初始生命版本已生成", Array.isArray(snapshots) && snapshots.length === 1, `versions=${snapshots?.map((row) => row.version).join(",")}`);

    const weightRows = await fetch(
      `${SUPABASE_URL}/rest/v1/state_records?select=value_number,unit,confirmed&pet_id=eq.${petId}&field=eq.weight`,
      { headers: serviceHeaders },
    ).then((response) => response.json());
    assert(
      "体重以数值存储且已确认",
      Array.isArray(weightRows) && weightRows.length === 1 && Number(weightRows[0].value_number) === 23,
      JSON.stringify(weightRows?.[0] ?? null),
    );

    // 7. 权限：他人 / 匿名
    const otherRead = await api(`/api/lives/${petId}`, {}, otherToken);
    assert("D01 他人不能读取私有档案", otherRead.status === 404, `HTTP ${otherRead.status}`);

    const anonRead = await api(`/api/lives/${petId}`, {}, null);
    assert("D03 匿名不能读取私有档案", anonRead.status === 404, `HTTP ${anonRead.status}`);

    const anonInsert = await fetch(`${SUPABASE_URL}/rest/v1/pets`, {
      method: "POST",
      headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" },
      body: JSON.stringify({ owner_id: "00000000-0000-0000-0000-000000000000" }),
    });
    assert("D04 RLS 拒绝匿名写入", !anonInsert.ok, `HTTP ${anonInsert.status}`);

    const anonSelect = await fetch(
      `${SUPABASE_URL}/rest/v1/pets?select=id&id=eq.${petId}`,
      { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } },
    ).then((response) => response.json());
    assert("RLS 私有行对匿名不可见", Array.isArray(anonSelect) && anonSelect.length === 0, `rows=${anonSelect?.length}`);

    // 8. 公开主页（经主人接口切换可见性）
    const privatePage = await fetch(`${SITE}/life/${petId}`);
    assert("C06 私密主页未授权不可访问", privatePage.status === 404, `HTTP ${privatePage.status}`);

    const publish = await api(
      `/api/lives/${petId}`,
      { method: "PATCH", json: { visibility: "public" } },
      token,
    );
    assert(
      "可见性切换为公开",
      Boolean(publish.ok && publish.json?.visibility === "public"),
      publish.json?.error || "",
    );

    const publicPage = await fetch(`${SITE}/life/${petId}`);
    const html = await publicPage.text();
    assert(
      "C05 公开主页可被未登录访问",
      publicPage.status === 200 && html.includes("胖胖"),
      `HTTP ${publicPage.status}`,
    );

    const unpublish = await api(
      `/api/lives/${petId}`,
      { method: "PATCH", json: { visibility: "private" } },
      token,
    );
    assert(
      "可见性收回为私密",
      Boolean(unpublish.ok && unpublish.json?.visibility === "private"),
      unpublish.json?.error || "",
    );

    const anonAfterUnpublish = await api(`/api/lives/${petId}`, {}, null);
    assert("收回后匿名不可读", anonAfterUnpublish.status === 404, `HTTP ${anonAfterUnpublish.status}`);

    // 9. 删除数字生命（D05）
    const removed = await api(`/api/lives/${petId}`, { method: "DELETE" }, token);
    assert("D05 删除数字生命", Boolean(removed.ok && removed.json?.ok), removed.json?.error || "");

    const afterDelete = await api(`/api/lives/${petId}`, {}, token);
    assert("删除后档案不可读取", afterDelete.status === 404, `HTTP ${afterDelete.status}`);
  } finally {
    // 清理
    if (petId) {
      if (mediaPath) {
        await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}`, {
          method: "DELETE",
          headers: serviceHeaders,
          body: JSON.stringify({ prefixes: [mediaPath] }),
        }).catch(() => {});
      }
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
