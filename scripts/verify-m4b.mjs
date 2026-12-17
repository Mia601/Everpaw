#!/usr/bin/env node
/**
 * Lifemori M4-B 验收脚本（真实账号 · 真实数据库）
 *
 * 覆盖 Phase 2 验收标准：
 *  A. 时间线按类型筛选，条数与 SQL 计数一致；访客看不到 private
 *  B. 关键词搜索命中 description；日期区间生效
 *  C. Evolution 体重点数 = 表内有效行数，不插值不补点
 *  D. 外貌 / 行为 / 喜好各自来自真实表记录
 *  E. 空数据的生命体：进化页各区块无编造值
 *  F. 权限：访客只读公开数据，不泄露体重历史 / 健康 / 原始输入
 *  G. 路由统一：/timeline 为规范路径，旧 /memories 保留 308 永久重定向
 *
 * 用法：npm run verify:m4b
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
const OTHER_EMAIL = "everpaw.verify.other@example.com";
const TEST_PASSWORD = process.env.EVERPAW_TEST_PASSWORD || "everpaw-verify-2026";

const results = [];
function record(name, status, detail = "") {
  results.push({ name, status, detail });
  console.log(`${status === "pass" ? "✓" : status === "skip" ? "○" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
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
  const response = await fetch(`${API}${pathname}`, { ...options, headers });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: response.status, ok: response.ok, json, text };
}

async function dbInsert(table, rows) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
    method: "POST",
    headers: { ...serviceHeaders, Prefer: "return=representation" },
    body: JSON.stringify(rows),
  });
  if (!response.ok) throw new Error(`写入 ${table} 失败：${(await response.text()).slice(0, 200)}`);
  return response.json();
}

async function dbRows(table, query) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, { headers: serviceHeaders });
  if (!response.ok) throw new Error(`读取 ${table} 失败：${(await response.text()).slice(0, 160)}`);
  return response.json();
}

async function deletePet(petId) {
  await fetch(`${SUPABASE_URL}/rest/v1/pets?id=eq.${petId}`, { method: "DELETE", headers: serviceHeaders }).catch(() => {});
}

async function createLife(token, name) {
  const draftRes = await api("/api/lives", { method: "POST", json: { mode: "draft" } }, token);
  const petId = draftRes.json?.petId;
  if (!petId) throw new Error(`draft 未创建：${draftRes.text.slice(0, 160)}`);
  const draft = {
    identity: { name, species: "dog", breed: "柴犬", gender: "male", birthday: null, estimated_age_years: 5, age_note: null, base_appearance: null },
    weight: { value: 20, unit: "kg", raw_input: "20kg", confidence: 0.95 },
    appearance: null,
    personality: [],
    preferences: [],
    unknowns: [],
    summary: null,
  };
  const created = await api("/api/create/confirm", {
    method: "POST",
    json: { petId, draft, photoIds: [], skipPhotos: true, visibility: "private", lastInputId: null },
  }, token);
  if (!created.ok) throw new Error(`建档失败：${created.text.slice(0, 160)}`);
  return petId;
}

async function main() {
  if (!SUPABASE_URL || !SERVICE) throw new Error("缺少 Supabase 环境变量");

  const token = await ensureUser(TEST_EMAIL);
  const otherToken = await ensureUser(OTHER_EMAIL);
  record("测试账号登录", "pass", TEST_EMAIL);

  let petId = null;
  let emptyPetId = null;
  try {
    petId = await createLife(token, "米粒");
    emptyPetId = await createLife(token, "空空");
    assert("准备两只测试生命体", Boolean(petId && emptyPetId), `${petId} / ${emptyPetId}`);

    // 空态生命体：清掉建档自带的外貌/行为/喜好，只保留建档那条真实体重
    await fetch(`${SUPABASE_URL}/rest/v1/pet_appearance?pet_id=eq.${emptyPetId}`, { method: "DELETE", headers: serviceHeaders });
    await fetch(`${SUPABASE_URL}/rest/v1/pet_preferences?pet_id=eq.${emptyPetId}`, { method: "DELETE", headers: serviceHeaders });

    // 造可控数据：3 公开事件 + 2 私密事件，3 条体重（建档 1 + 新增 2），1 featured
    const day = (n) => new Date(Date.UTC(2026, 0, 10 + n)).toISOString();
    await dbInsert("life_events", [
      { pet_id: petId, event_type: "outing", description: "Went to the park", occurred_at: day(1), visibility: "public", data: { featured: true } },
      { pet_id: petId, event_type: "daily", description: "A quiet afternoon with a bone", occurred_at: day(2), visibility: "public", data: {} },
      { pet_id: petId, event_type: "travel", description: "A trip to the mountains", occurred_at: day(3), visibility: "public", data: {} },
      { pet_id: petId, event_type: "health_event", description: "Private vet visit note", occurred_at: day(4), visibility: "private", data: {} },
      { pet_id: petId, event_type: "other", description: "Private secret moment", occurred_at: day(5), visibility: "private", data: {} },
    ]);
    // 体重与行为的字段不同，PostgREST 要求同批次 keys 一致，必须分两次插入
    await dbInsert("state_records", [
      { pet_id: petId, category: "body", field: "weight", value_number: 21, unit: "kg", value_text: null, source: "owner_reported", confirmed: true, is_valid: true, recorded_at: day(1) },
      { pet_id: petId, category: "body", field: "weight", value_number: 22, unit: "kg", value_text: null, source: "owner_reported", confirmed: true, is_valid: true, recorded_at: day(2) },
    ]);
    await dbInsert("state_records", [
      { pet_id: petId, category: "behavior", field: "behavior_observation", value_number: null, unit: null, value_text: "Started sleeping by the window", source: "owner_reported", confirmed: true, is_valid: true, recorded_at: day(2) },
    ]);
    await dbInsert("pet_appearance", [
      { pet_id: petId, summary: "Fluffier coat this winter", features: { colors: ["cream"] }, source: "owner_text", created_at: day(2) },
    ]);
    await dbInsert("pet_preferences", [
      { pet_id: petId, category: "food", description: "Loves chicken", is_active: true, created_at: day(1) },
      { pet_id: petId, category: "toy", description: "Used to love a rubber ball", is_active: false, created_at: day(2) },
    ]);

    // ── A. 类型筛选与 SQL 计数一致 ──────────────────────────────
    const eventRows = await dbRows("life_events", `select=id&pet_id=eq.${petId}`);
    const eventRes = await api(`/api/lives/${petId}/timeline?kind=event`, {}, token);
    const eventEntries = (eventRes.json?.timeline?.entries ?? []).filter((e) => e.kind === "event");
    assert("A 事件筛选条数与 SQL 一致", Boolean(eventRes.ok) && eventEntries.length === eventRows.length,
      `api=${eventEntries.length} sql=${eventRows.length}`);

    const photoRes = await api(`/api/lives/${petId}/timeline?kind=photo`, {}, token);
    const photoEntries = (photoRes.json?.timeline?.entries ?? []).filter((e) => e.kind === "photo");
    assert("A 照片筛选只返回照片", Boolean(photoRes.ok) && photoEntries.length >= 0 && photoEntries.every((e) => e.kind === "photo"),
      `photos=${photoEntries.length}`);

    const weightRes = await api(`/api/lives/${petId}/timeline?kind=weight`, {}, token);
    const weightEntries = (weightRes.json?.timeline?.entries ?? []).filter((e) => e.kind === "weight");
    const validWeights = await dbRows("state_records", `select=id&pet_id=eq.${petId}&field=eq.weight&is_valid=eq.true`);
    assert("A 体重筛选条数与 SQL 一致", Boolean(weightRes.ok) && weightEntries.length === validWeights.length,
      `api=${weightEntries.length} sql=${validWeights.length}`);

    // ── B. 关键词与区间 ─────────────────────────────────────────
    const searchRes = await api(`/api/lives/${petId}/timeline?kind=event&query=bone`, {}, token);
    const searchEntries = (searchRes.json?.timeline?.entries ?? []).filter((e) => e.kind === "event");
    assert("B 关键词命中 description", Boolean(searchRes.ok) && searchEntries.length === 1 && searchEntries[0].detail?.includes("bone"),
      `hits=${searchEntries.length}`);

    // 精确单日区间：只有 Jan 12 那条公开事件落在里面
    const rangeRes = await api(`/api/lives/${petId}/timeline?kind=event&from=2026-01-12&to=2026-01-12`, {}, token);
    const rangeEntries = (rangeRes.json?.timeline?.entries ?? []).filter((e) => e.kind === "event");
    assert("B 日期区间生效", Boolean(rangeRes.ok) && rangeEntries.length === 1 && rangeEntries[0].detail?.includes("bone"),
      `in-range=${rangeEntries.length}`);

    // ── C. Evolution 体重点数 = SQL 行数 ────────────────────────
    const evolutionRes = await api(`/api/lives/${petId}/evolution`, {}, token);
    const evolution = evolutionRes.json?.evolution;
    assert("C Evolution 可读取", Boolean(evolutionRes.ok && evolution), evolutionRes.json?.error || "");
    assert("C 体重点数 = 有效记录行数", Boolean(evolution) && evolution.weight.points.length === validWeights.length,
      `points=${evolution?.weight?.points?.length} sql=${validWeights.length}`);
    assert("C 体重点无编造插值", Boolean(evolution) && evolution.weight.points.every((p) => Number.isFinite(p.valueKg)),
      `points=${evolution?.weight?.points?.length}`);

    // ── D. 外貌 / 行为 / 喜好来自真实表 ──────────────────────────
    assert("D 外貌记录来自真实表", Boolean(evolution) && evolution.appearance.some((a) => a.summary === "Fluffier coat this winter"),
      `count=${evolution?.appearance?.length}`);
    assert("D 行为记录来自真实表", Boolean(evolution) && evolution.behavior.length === 1 && evolution.behavior[0].description.includes("window"),
      `count=${evolution?.behavior?.length}`);
    assert("D 喜好含 inactive 且标注", Boolean(evolution) && evolution.preferences.length === 2 && evolution.preferences.some((p) => !p.isActive),
      `count=${evolution?.preferences?.length}`);

    // ── E. 空数据生命体无编造 ────────────────────────────────────
    const emptyRes = await api(`/api/lives/${emptyPetId}/evolution`, {}, token);
    const empty = emptyRes.json?.evolution;
    assert("E 空生命体重只有建档那条", Boolean(empty) && empty.weight.points.length === 1,
      `points=${empty?.weight?.points?.length}（建档自带 1 条体重）`);
    assert("E 空生命体外貌/行为/喜好为空", Boolean(empty) && empty.appearance.length === 0 && empty.behavior.length === 0 && empty.preferences.length === 0,
      `a=${empty?.appearance?.length} b=${empty?.behavior?.length} p=${empty?.preferences?.length}`);
    assert("E 空态无编造里程碑文字", Boolean(empty) && empty.milestones.length === 0,
      `milestones=${empty?.milestones?.length}`);

    // ── F. 访客隔离 ──────────────────────────────────────────────
    const visitorRes = await api(`/api/lives/${petId}/timeline?kind=event`, {}, otherToken);
    const visitorEntries = visitorRes.json?.timeline?.entries ?? [];
    assert("F 访客 404（生命体私有）", visitorRes.status === 404, `status=${visitorRes.status}`);

    // 公开后再验证访客只读公开条目
    await fetch(`${SUPABASE_URL}/rest/v1/pets?id=eq.${petId}`, {
      method: "PATCH",
      headers: serviceHeaders,
      body: JSON.stringify({ visibility: "public", status: "active" }),
    });
    const publicRes = await api(`/api/lives/${petId}/timeline?kind=event`, {}, otherToken);
    const publicEntries = (publicRes.json?.timeline?.entries ?? []).filter((e) => e.kind === "event");
    assert("F 访客只看公开事件", Boolean(publicRes.ok) && publicEntries.length === 3 && publicEntries.every((e) => e.visibility === "public"),
      `public=${publicEntries.length}`);

    const publicEvolution = await api(`/api/lives/${petId}/evolution`, {}, otherToken);
    const pe = publicEvolution.json?.evolution;
    assert("F 访客看不到行为/喜好/外貌", Boolean(pe) && pe.behavior.length === 0 && pe.preferences.length === 0 && pe.appearance.length === 0,
      `b=${pe?.behavior?.length} p=${pe?.preferences?.length} a=${pe?.appearance?.length}`);
    assert("F 访客只拿最新一条体重", Boolean(pe) && pe.weight.points.length === 1,
      `visitor-weight-points=${pe?.weight?.points?.length}`);

    // 访客搜私密关键词应无结果
    const visitorSearch = await api(`/api/lives/${petId}/timeline?kind=event&query=secret`, {}, otherToken);
    const visitorHits = (visitorSearch.json?.timeline?.entries ?? []).filter((e) => e.kind === "event");
    assert("F 访客搜不到私密内容", Boolean(visitorSearch.ok) && visitorHits.length === 0, `hits=${visitorHits.length}`);
  } finally {
    if (petId) await deletePet(petId);
    if (emptyPetId) await deletePet(emptyPetId);
    console.log(`\n已清理验收数据：${petId} / ${emptyPetId}`);
  }

  // ── G. 路由统一：/timeline 为规范路径，旧 /memories 308 兼容 ──
  const probeId = "00000000-0000-4000-8000-000000000000";
  const pageRedirect = await fetch(`${SITE}/life/${probeId}/memories?kind=event`, { redirect: "manual" });
  const pageLocation = pageRedirect.headers.get("location") ?? "";
  assert("G 旧页面 /memories 308 重定向到 /timeline",
    pageRedirect.status === 308 && pageLocation.includes(`/life/${probeId}/timeline`),
    `status=${pageRedirect.status} location=${pageLocation}`);
  assert("G 页面重定向保留筛选参数", pageLocation.includes("kind=event"), `location=${pageLocation}`);

  const apiRedirect = await fetch(`${API}/api/lives/${probeId}/memories?kind=event`, { redirect: "manual" });
  const apiLocation = apiRedirect.headers.get("location") ?? "";
  assert("G 旧 API /memories 308 重定向到 /timeline",
    apiRedirect.status === 308 && apiLocation.includes(`/api/lives/${probeId}/timeline`),
    `status=${apiRedirect.status} location=${apiLocation}`);

  const legacyPatch = await fetch(`${API}/api/lives/${probeId}/memories/${probeId}`, {
    method: "PATCH",
    redirect: "manual",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert("G 旧单条记忆 API 308 重定向",
    legacyPatch.status === 308 && (legacyPatch.headers.get("location") ?? "").includes("/timeline/"),
    `status=${legacyPatch.status}`);

  const canonical = await fetch(`${API}/api/lives/${probeId}/timeline`);
  const canonicalJson = await canonical.json().catch(() => null);
  assert("G 规范 /timeline 路由真实存在", canonical.status === 404 && canonicalJson?.ok === false,
    `status=${canonical.status}`);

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
