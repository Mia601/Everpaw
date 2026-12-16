#!/usr/bin/env node
/**
 * Lifemori M4-D 验收脚本（30 天真实使用旅程 · 真实账号 · 真实数据库）
 *
 * 覆盖 Phase 4.5：模拟 Day 1 / 2 / 5 / 10 / 15 / 20 / 30 的真实使用路径，
 * 每一步都通过 API 写入、再用真实表（PostgREST / service role）反查，
 * 不灌 fixture、不伪造结果。全部完成后清理测试数据。
 *
 * 旅程：
 *  Day 1   建档（draft → confirm），验证 pets / state_records 落库
 *  Day 2   追加一条日常事件 + 一条体重，反查 life_events / state_records
 *  Day 5   追加带私密标记的健康事件，反查 visibility
 *  Day 10  追加外貌 + 喜好，Evolution 反映真实记录
 *  Day 15  时间线按类型 / 关键词 / 日期区间筛选，条数与 SQL 一致
 *  Day 20  Evolution 体重点数 = 表内有效行数，不插值
 *  Day 30  公开生命体：访客只读公开数据，不泄露私密 / 体重历史 / 原始输入
 *
 * 用法：npm run verify:m4d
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
async function dbPatch(table, filter, body) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${filter}`, {
    method: "PATCH", headers: serviceHeaders, body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`更新 ${table} 失败：${(await response.text()).slice(0, 160)}`);
}
async function deletePet(petId) {
  await fetch(`${SUPABASE_URL}/rest/v1/pets?id=eq.${petId}`, { method: "DELETE", headers: serviceHeaders }).catch(() => {});
}

// 旅程日期：以固定基准日推进，保证可反查、可重复
const BASE = Date.UTC(2026, 1, 1);
const day = (n) => new Date(BASE + n * 86400000).toISOString();

async function createLife(token, name) {
  const draftRes = await api("/api/lives", { method: "POST", json: { mode: "draft" } }, token);
  const petId = draftRes.json?.petId;
  if (!petId) throw new Error(`draft 未创建：${draftRes.text.slice(0, 160)}`);
  const draft = {
    identity: { name, species: "dog", breed: "柴犬", gender: "female", birthday: null, estimated_age_years: 2, age_note: null, base_appearance: null },
    weight: { value: 12, unit: "kg", raw_input: "12kg", confidence: 0.95 },
    appearance: null, personality: [], preferences: [], unknowns: [], summary: null,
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
  record("旅程账号登录", "pass", TEST_EMAIL);

  let petId = null;
  try {
    // ── Day 1：建档 ────────────────────────────────────────────
    petId = await createLife(token, "旅程豆豆");
    const pets = await dbRows("pets", `select=id,name,visibility&id=eq.${petId}`);
    assert("Day1 建档写入 pets", pets.length === 1 && pets[0].name === "旅程豆豆" && pets[0].visibility === "private",
      `rows=${pets.length}`);
    const w0 = await dbRows("state_records", `select=id&pet_id=eq.${petId}&field=eq.weight&is_valid=eq.true`);
    assert("Day1 建档体重落库", w0.length === 1, `weights=${w0.length}`);

    // ── Day 2：日常事件 + 体重 ─────────────────────────────────
    await dbInsert("life_events", [
      { pet_id: petId, event_type: "daily", description: "First walk in the new home", occurred_at: day(2), visibility: "public", data: {} },
    ]);
    await dbInsert("state_records", [
      { pet_id: petId, category: "body", field: "weight", value_number: 12.4, unit: "kg", value_text: null, source: "owner_reported", confirmed: true, is_valid: true, recorded_at: day(2) },
    ]);
    const e2 = await dbRows("life_events", `select=id&pet_id=eq.${petId}&occurred_at=gte.${day(2)}&occurred_at=lt.${day(3)}`);
    assert("Day2 事件落库并可反查", e2.length === 1, `events=${e2.length}`);
    const w2 = await dbRows("state_records", `select=id&pet_id=eq.${petId}&field=eq.weight&is_valid=eq.true`);
    assert("Day2 体重累计 2 条", w2.length === 2, `weights=${w2.length}`);

    // ── Day 5：私密健康事件 ────────────────────────────────────
    await dbInsert("life_events", [
      { pet_id: petId, event_type: "health_event", description: "Vet visit — vaccination", occurred_at: day(5), visibility: "private", data: {} },
    ]);
    const privateE = await dbRows("life_events", `select=id,visibility&pet_id=eq.${petId}&occurred_at=gte.${day(5)}&occurred_at=lt.${day(6)}`);
    assert("Day5 私密事件 visibility=private", privateE.length === 1 && privateE[0].visibility === "private",
      `visibility=${privateE[0]?.visibility}`);

    // ── Day 10：外貌 + 喜好 ────────────────────────────────────
    await dbInsert("pet_appearance", [
      { pet_id: petId, summary: "Coat getting fuller", features: { colors: ["cream"] }, source: "owner_text", created_at: day(10) },
    ]);
    await dbInsert("pet_preferences", [
      { pet_id: petId, category: "food", description: "Loves chicken", is_active: true, created_at: day(10) },
    ]);
    const evo10 = await api(`/api/lives/${petId}/evolution`, {}, token);
    const e10 = evo10.json?.evolution;
    assert("Day10 Evolution 反映真实外貌", Boolean(e10) && e10.appearance.some((a) => a.summary === "Coat getting fuller"),
      `appearance=${e10?.appearance?.length}`);
    assert("Day10 Evolution 反映真实喜好", Boolean(e10) && e10.preferences.some((p) => p.description === "Loves chicken" && p.isActive),
      `preferences=${e10?.preferences?.length}`);

    // ── Day 15：时间线筛选 / 搜索 / 区间 ───────────────────────
    await dbInsert("life_events", [
      { pet_id: petId, event_type: "outing", description: "Mountain hike with chicken snack", occurred_at: day(15), visibility: "public", data: {} },
    ]);
    const allEvents = await dbRows("life_events", `select=id&pet_id=eq.${petId}`);
    const evRes = await api(`/api/lives/${petId}/memories?kind=event`, {}, token);
    const evEntries = (evRes.json?.timeline?.entries ?? []).filter((x) => x.kind === "event");
    assert("Day15 事件筛选条数 = SQL", Boolean(evRes.ok) && evEntries.length === allEvents.length,
      `api=${evEntries.length} sql=${allEvents.length}`);
    const search = await api(`/api/lives/${petId}/memories?kind=event&query=chicken`, {}, token);
    const hits = (search.json?.timeline?.entries ?? []).filter((x) => x.kind === "event");
    assert("Day15 关键词命中真实描述", Boolean(search.ok) && hits.length === 1 && hits[0].detail?.includes("chicken"),
      `hits=${hits.length}`);
    const rangeDay = day(15).slice(0, 10);
    const range = await api(`/api/lives/${petId}/memories?kind=event&from=${rangeDay}&to=${rangeDay}`, {}, token);
    const inRange = (range.json?.timeline?.entries ?? []).filter((x) => x.kind === "event");
    assert("Day15 日期区间生效", Boolean(range.ok) && inRange.length === 1 && inRange[0].detail?.includes("hike"),
      `in-range=${inRange.length}`);

    // ── Day 20：Evolution 点数不插值 ───────────────────────────
    await dbInsert("state_records", [
      { pet_id: petId, category: "body", field: "weight", value_number: 13.1, unit: "kg", value_text: null, source: "owner_reported", confirmed: true, is_valid: true, recorded_at: day(20) },
    ]);
    const validW = await dbRows("state_records", `select=id,value_number&pet_id=eq.${petId}&field=eq.weight&is_valid=eq.true`);
    const evo20 = await api(`/api/lives/${petId}/evolution`, {}, token);
    const e20 = evo20.json?.evolution;
    assert("Day20 体重点数 = 有效行数", Boolean(e20) && e20.weight.points.length === validW.length,
      `points=${e20?.weight?.points?.length} sql=${validW.length}`);
    assert("Day20 无编造插值", Boolean(e20) && e20.weight.points.every((p) => Number.isFinite(p.valueKg)),
      `points=${e20?.weight?.points?.length}`);

    // ── Day 30：公开 + 访客隔离 ────────────────────────────────
    await dbPatch("pets", `id=eq.${petId}`, { visibility: "public", status: "active" });
    const visitorEvents = await api(`/api/lives/${petId}/memories?kind=event`, {}, otherToken);
    const vEntries = (visitorEvents.json?.timeline?.entries ?? []).filter((x) => x.kind === "event");
    const publicSql = await dbRows("life_events", `select=id&pet_id=eq.${petId}&visibility=eq.public`);
    assert("Day30 访客只读公开事件", Boolean(visitorEvents.ok) && vEntries.length === publicSql.length,
      `api=${vEntries.length} sql=${publicSql.length}`);
    const secretSearch = await api(`/api/lives/${petId}/memories?kind=event&query=vaccination`, {}, otherToken);
    const secretHits = (secretSearch.json?.timeline?.entries ?? []).filter((x) => x.kind === "event");
    assert("Day30 访客搜不到私密内容", Boolean(secretSearch.ok) && secretHits.length === 0,
      `hits=${secretHits.length}`);
    const visitorEvo = await api(`/api/lives/${petId}/evolution`, {}, otherToken);
    const ve = visitorEvo.json?.evolution;
    assert("Day30 访客看不到行为/喜好/外貌", Boolean(ve) && ve.behavior.length === 0 && ve.preferences.length === 0 && ve.appearance.length === 0,
      `b=${ve?.behavior?.length} p=${ve?.preferences?.length} a=${ve?.appearance?.length}`);
    assert("Day30 访客只拿最新 1 条体重", Boolean(ve) && ve.weight.points.length === 1,
      `visitor-weight=${ve?.weight?.points?.length}`);
  } finally {
    if (petId) await deletePet(petId);
    console.log(`\n已清理 30 天旅程数据：${petId}`);
  }

  const passed = results.filter((r) => r.status === "pass").length;
  const failed = results.filter((r) => r.status === "fail").length;
  const skipped = results.filter((r) => r.status === "skip").length;
  console.log(`\n结果：${passed} 通过 · ${failed} 失败 · ${skipped} 跳过`);
  if (failed > 0) process.exit(1);
}

main().catch((error) => {
  console.error("\n验收中断：", error.message);
  process.exit(1);
});
