#!/usr/bin/env node
/**
 * Lifemori M4-E 验收脚本（并发确认防护 + 共享限流）
 *
 *  A. 纯逻辑单测（加载真实 rate-limit-core.ts 源码）：固定窗口计数 / 窗口重置 / 键隔离 / 清理
 *  B. 静态自洽：rate_limit migration 结构、rate-limit.ts 共享调用与降级路径、所有调用点均 await
 *  C. 真实 API 并发：
 *     - studio confirm 同一 input 并发两次，只写入一次，另一方幂等返回 alreadyApplied
 *     - 写入失败时释放抢占（applied_at 复原为 null），随后可正常重试
 *     - create confirm 同一 draft 并发两次，只 finalize 一次（初始体重/事件/快照无重复）
 *  D. 共享限流 RPC 真实生效：service_role 可调、并发原子计数、匿名不可调用
 *     （D 失败通常意味着 rate_limit migration 未执行，生产已静默降级为内存限流）
 *
 * 前置：API 服务已在 EVERPAW_API_BASE_URL 运行（沿用 m1–m4d 约定）；
 *       Supabase 已执行 20261216200000_everpaw_rate_limit.sql。
 * 用法：npm run verify:m4e
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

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

const results = [];
function record(name, status, detail = "") {
  results.push({ name, status, detail });
  console.log(`${status === "pass" ? "✓" : status === "skip" ? "○" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
}
const assert = (name, condition, detail) => record(name, condition ? "pass" : "fail", detail);

async function loadCore() {
  const source = fs.readFileSync(path.join(ROOT, "packages/shared/lib/rate-limit-core.ts"), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
}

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
  if (!petId) return;
  await fetch(`${SUPABASE_URL}/rest/v1/pets?id=eq.${petId}`, { method: "DELETE", headers: serviceHeaders }).catch(() => {});
}

function draftPayload(name) {
  return {
    identity: { name, species: "dog", breed: "柴犬", gender: "male", birthday: null, estimated_age_years: 5, age_note: null, base_appearance: null },
    weight: { value: 20, unit: "kg", raw_input: "20kg", confidence: 0.95 },
    appearance: null,
    personality: [],
    preferences: [],
    unknowns: [],
    summary: null,
  };
}

async function createLife(token, name) {
  const draftRes = await api("/api/lives", { method: "POST", json: { mode: "draft" } }, token);
  const petId = draftRes.json?.petId;
  if (!petId) throw new Error(`draft 未创建：${draftRes.text.slice(0, 160)}`);
  const created = await api("/api/create/confirm", {
    method: "POST",
    json: { petId, draft: draftPayload(name), photoIds: [], skipPhotos: true, visibility: "private", lastInputId: null },
  }, token);
  if (!created.ok) throw new Error(`建档失败：${created.text.slice(0, 160)}`);
  return petId;
}

async function insertProcessedInput(petId, weightItem) {
  const rows = await dbInsert("life_inputs", [
    {
      pet_id: petId,
      raw_text: "Weight check from verify-m4e",
      status: "processed",
      input_time: new Date().toISOString(),
      processed_at: new Date().toISOString(),
      model: "verify-m4e",
      ai_output: {
        intent: "update",
        summary: null,
        items: [weightItem],
        questions: [],
        safety_flags: [],
      },
    },
  ]);
  return rows[0].id;
}

async function main() {
  if (!SUPABASE_URL || !SERVICE) throw new Error("缺少 Supabase 环境变量");

  // ── A. 纯逻辑单测：内存降级限流器 ────────────────────────────
  const core = await loadCore();
  const limiter = core.createMemoryLimiter();
  const t0 = 1_000_000;
  const first = limiter.consume("k1", 2, 1000, t0);
  const second = limiter.consume("k1", 2, 1000, t0 + 100);
  const third = limiter.consume("k1", 2, 1000, t0 + 400);
  const reset = limiter.consume("k1", 2, 1000, t0 + 1000);
  const otherKey = limiter.consume("k2", 1, 1000, t0 + 400);

  assert("A 窗口内前两次允许", first.allowed && second.allowed, `remaining=${first.remaining},${second.remaining}`);
  assert("A remaining 递减到 0", first.remaining === 1 && second.remaining === 0);
  assert("A 超限拒绝并给出 retryAfterMs", !third.allowed && third.remaining === 0 && third.retryAfterMs === 600,
    `retryAfterMs=${third.retryAfterMs}`);
  assert("A 窗口到期后重新允许", reset.allowed && reset.remaining === 1);
  assert("A 不同 key 互不影响", otherKey.allowed && otherKey.remaining === 0);

  const pruneLimiter = core.createMemoryLimiter();
  pruneLimiter.consume("a", 5, 1000, t0);
  pruneLimiter.consume("b", 5, 1000, t0 + 100);
  pruneLimiter.prune(t0 + 1000);
  assert("A prune 清理过期桶", pruneLimiter.size() === 1, `size=${pruneLimiter.size()}`);
  pruneLimiter.reset();
  assert("A reset 清空全部桶", pruneLimiter.size() === 0);

  // ── B. 静态自洽 ──────────────────────────────────────────────
  const sqlPath = path.join(ROOT, "supabase/migrations/20261216200000_everpaw_rate_limit.sql");
  const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, "utf8") : "";
  assert("B migration 文件存在", sql.length > 0);
  assert("B 建 rate_limit_buckets 表", /create table if not exists public\.rate_limit_buckets/i.test(sql));
  assert("B 定义 consume_rate_limit 函数", /create or replace function public\.consume_rate_limit/i.test(sql));
  assert("B 计数用原子 upsert（on conflict do update）", /on conflict \(key\) do update/i.test(sql));
  assert("B security definer + 固定 search_path", /security definer[\s\S]*set search_path = public/i.test(sql));
  assert("B 开启 RLS 并撤销 anon/authenticated",
    /enable row level security/i.test(sql) &&
      /revoke all on table public\.rate_limit_buckets from public, anon, authenticated/i.test(sql));
  assert("B 函数只授予 service_role",
    /revoke all on function public\.consume_rate_limit[\s\S]*from public, anon, authenticated/i.test(sql) &&
      /grant execute on function public\.consume_rate_limit[\s\S]*to service_role/i.test(sql));

  const rlPath = path.join(ROOT, "packages/shared/lib/rate-limit.ts");
  const rl = fs.existsSync(rlPath) ? fs.readFileSync(rlPath, "utf8") : "";
  assert("B rate-limit.ts 优先调用共享 RPC", /\.rpc\("consume_rate_limit"/.test(rl));
  assert("B rate-limit.ts 保留进程内降级", /createMemoryLimiter/.test(rl) && /memory\.consume\(/.test(rl));

  function walk(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (entry.name === "route.ts") out.push(full);
    }
    return out;
  }
  const routeFiles = walk(path.join(ROOT, "apps/api/src/app/api"));
  const unawaited = [];
  for (const file of routeFiles) {
    const source = fs.readFileSync(file, "utf8");
    for (const line of source.split("\n")) {
      if (/(^|[^a-zA-Z])rateLimit\(/.test(line) && line.includes("= rateLimit(")) {
        unawaited.push(`${path.relative(ROOT, file)}: ${line.trim()}`);
      }
    }
  }
  assert("B 所有 API 限流调用均已 await", unawaited.length === 0, unawaited.slice(0, 3).join(" | "));

  // ── C. 真实 API 并发 ────────────────────────────────────────
  const token = await ensureUser(TEST_EMAIL);
  record("测试账号登录", "pass", TEST_EMAIL);

  let petId = null;
  let draftPetId = null;
  try {
    petId = await createLife(token, "并发验证");

    // C1: studio confirm 并发两次只写一次
    const item = { id: "w1", kind: "weight", value: 12.5, unit: "kg", note: "verify-m4e", confidence: 0.9 };
    const inputId = await insertProcessedInput(petId, item);
    const body = { inputId, items: [item], skippedItemIds: [], rejectedItemIds: [] };

    const [confirmA, confirmB] = await Promise.all([
      api(`/api/lives/${petId}/studio/confirm`, { method: "POST", json: body }, token),
      api(`/api/lives/${petId}/studio/confirm`, { method: "POST", json: body }, token),
    ]);

    const okPair = confirmA.ok && confirmB.ok && confirmA.json?.ok && confirmB.json?.ok;
    assert("C 并发确认两次请求均成功返回", okPair, `status=${confirmA.status},${confirmB.status}`);

    const appliedCount = [confirmA, confirmB].filter((res) => res.json?.alreadyApplied === false).length;
    const alreadyCount = [confirmA, confirmB].filter((res) => res.json?.alreadyApplied === true).length;
    assert("C 只有一个请求真正写入", appliedCount === 1 && alreadyCount === 1,
      `applied=${appliedCount} already=${alreadyCount}`);

    const weights = await dbRows("state_records",
      `pet_id=eq.${petId}&field=eq.weight&source_input_id=eq.${inputId}&select=id`);
    assert("C 体重记录只落一条（无并发双写）", weights.length === 1, `rows=${weights.length}`);

    const inputAfter = await dbRows("life_inputs", `id=eq.${inputId}&select=applied_at,applied_output`);
    assert("C 输入已标记 applied_at", Boolean(inputAfter[0]?.applied_at), `applied_at=${inputAfter[0]?.applied_at}`);

    // C2: 写入失败时释放抢占，随后可重试
    const badItem = { id: "w2", kind: "weight", value: 400, unit: "kg", note: "too heavy", confidence: 0.9 };
    const badInputId = await insertProcessedInput(petId, badItem);
    const badRes = await api(`/api/lives/${petId}/studio/confirm`, {
      method: "POST",
      json: { inputId: badInputId, items: [badItem], skippedItemIds: [], rejectedItemIds: [] },
    }, token);
    assert("C 非法体重被拒绝（400）", badRes.status === 400 && badRes.json?.ok === false,
      `status=${badRes.status}`);

    const released = await dbRows("life_inputs", `id=eq.${badInputId}&select=applied_at`);
    assert("C 失败后释放抢占（applied_at 为空）", released[0]?.applied_at == null,
      `applied_at=${released[0]?.applied_at}`);

    const retryItem = { id: "w3", kind: "weight", value: 11, unit: "kg", note: "retry ok", confidence: 0.9 };
    const retryRes = await api(`/api/lives/${petId}/studio/confirm`, {
      method: "POST",
      json: { inputId: badInputId, items: [retryItem], skippedItemIds: [], rejectedItemIds: [] },
    }, token);
    assert("C 释放后可正常重试写入", retryRes.ok && retryRes.json?.ok && retryRes.json?.alreadyApplied === false,
      `status=${retryRes.status}`);
    const retryWeights = await dbRows("state_records",
      `pet_id=eq.${petId}&field=eq.weight&source_input_id=eq.${badInputId}&select=id`);
    assert("C 重试写入记录仅一条", retryWeights.length === 1, `rows=${retryWeights.length}`);

    // C3: create confirm 并发两次只建档一次
    const draftRes = await api("/api/lives", { method: "POST", json: { mode: "draft" } }, token);
    draftPetId = draftRes.json?.petId;
    if (!draftPetId) throw new Error(`draft 未创建：${draftRes.text.slice(0, 160)}`);
    const confirmBody = {
      petId: draftPetId,
      draft: draftPayload("并发建档"),
      photoIds: [],
      skipPhotos: true,
      visibility: "private",
      lastInputId: null,
    };
    const [createA, createB] = await Promise.all([
      api("/api/create/confirm", { method: "POST", json: confirmBody }, token),
      api("/api/create/confirm", { method: "POST", json: confirmBody }, token),
    ]);
    const createOk = createA.ok && createB.ok && createA.json?.ok && createB.json?.ok;
    assert("C 并发建档两次请求均返回成功", createOk, `status=${createA.status},${createB.status}`);

    const freshCount = [createA, createB].filter((res) => res.json?.alreadyCreated !== true).length;
    assert("C 只有一个请求真正完成建档", freshCount === 1, `fresh=${freshCount}`);

    const initWeights = await dbRows("state_records",
      `pet_id=eq.${draftPetId}&field=eq.weight&select=id`);
    const initEvents = await dbRows("life_events",
      `pet_id=eq.${draftPetId}&event_type=eq.life_created&select=id`);
    const initSnapshots = await dbRows("life_snapshots",
      `pet_id=eq.${draftPetId}&select=id`);
    assert("C 初始体重只写一条", initWeights.length === 1, `rows=${initWeights.length}`);
    assert("C life_created 事件只写一条", initEvents.length === 1, `rows=${initEvents.length}`);
    assert("C 初始快照只写一条", initSnapshots.length === 1, `rows=${initSnapshots.length}`);

    const petRows = await dbRows("pets", `id=eq.${draftPetId}&select=status,name`);
    assert("C 建档后状态为 active", petRows[0]?.status === "active", `status=${petRows[0]?.status}`);
  } finally {
    await deletePet(petId);
    await deletePet(draftPetId);
  }

  // ── D. 共享限流 RPC 真实生效（需已执行 20261216200000 migration） ──
  // 目的：守护"生产确实在用跨实例共享计数"，而不是静默降级到进程内内存限流。
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const rpc = async (pKey, pLimit, pWindowMs, headers = serviceHeaders) => {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/consume_rate_limit`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ p_key: pKey, p_limit: pLimit, p_window_ms: pWindowMs }),
    });
    let json = null;
    try { json = await response.json(); } catch { json = null; }
    return { status: response.status, json };
  };

  const single = await rpc(`verify-m4e-rl-${Date.now()}`, 3, 60_000);
  assert("D service_role 可调用共享限流 RPC", single.status === 200 && single.json?.allowed === true,
    `status=${single.status}（若 404 请执行 rate_limit migration）`);
  assert("D RPC 返回递减的 remaining", single.json?.remaining === 2, `remaining=${single.json?.remaining}`);

  const concurrentKey = `verify-m4e-rl-concurrent-${Date.now()}`;
  const calls = await Promise.all(Array.from({ length: 5 }, () => rpc(concurrentKey, 3, 60_000)));
  const allowedCount = calls.filter((item) => item.json?.allowed === true).length;
  const counts = calls.map((item) => item.json?.count)
    .filter((value) => typeof value === "number").sort((a, b) => a - b);
  assert("D 并发 5 次只放行 3 次（跨实例共享计数）", allowedCount === 3, `allowed=${allowedCount}`);
  assert("D 原子 upsert 产生唯一递增计数", counts.join(",") === "1,2,3,4,5", `counts=${counts.join(",")}`);
  const deniedCall = calls.find((item) => item.json?.allowed === false);
  assert("D 超限返回 retry_after_ms", Number(deniedCall?.json?.retry_after_ms) > 0,
    `retry_after_ms=${deniedCall?.json?.retry_after_ms}`);

  if (anon) {
    const anonRes = await rpc(`verify-m4e-anon-${Date.now()}`, 3, 60_000,
      { apikey: anon, Authorization: `Bearer ${anon}` });
    assert("D 匿名不可调用共享限流 RPC", anonRes.status >= 400 || anonRes.json?.allowed !== true,
      `status=${anonRes.status}`);
  } else {
    record("D 匿名不可调用共享限流 RPC", "skip", "缺少 NEXT_PUBLIC_SUPABASE_ANON_KEY");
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
