#!/usr/bin/env node
/**
 * Lifemori M4-C 验收脚本（骨架模式）
 *
 * 覆盖 Phase 3「先做骨架」的验收边界：无真实 Key / 无迁移表时不得返回任何假结果。
 *  A. 纯逻辑单测（加载真实 jobs.ts 源码）：状态机 / 配额 / 幂等 / 重试 / 成本
 *  B. migration 自洽：visual_generations / 约束 / 索引 / RLS / 配额时间戳齐全
 *  C. HTTP 禁用态：未登录 401、主人 GET/POST 返回 503 VISUAL_UNAVAILABLE，且无伪造数据
 *
 * 前置：API 服务已在 EVERPAW_API_BASE_URL 运行（沿用 m1–m4b 约定）。
 * 用法：npm run verify:m4c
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

/** 用 TypeScript 转译真实 jobs.ts，再以 data URL 动态 import，测的是线上同一份源码。 */
async function loadJobs() {
  const source = fs.readFileSync(path.join(ROOT, "packages/shared/lib/visual/jobs.ts"), "utf8");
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

async function createLife(token, name) {
  const draftRes = await api("/api/lives", { method: "POST", json: { mode: "draft" } }, token);
  const petId = draftRes.json?.petId;
  if (!petId) throw new Error(`draft 未创建：${draftRes.text.slice(0, 160)}`);
  const draft = {
    identity: { name, species: "dog", breed: "柴犬", gender: "male", birthday: null, estimated_age_years: 5, age_note: null, base_appearance: null },
    weight: { value: 20, unit: "kg", raw_input: "20kg", confidence: 0.95 },
    appearance: null, personality: [], preferences: [], unknowns: [], summary: null,
  };
  const created = await api("/api/create/confirm", {
    method: "POST",
    json: { petId, draft, photoIds: [], skipPhotos: true, visibility: "private", lastInputId: null },
  }, token);
  if (!created.ok) throw new Error(`建档失败：${created.text.slice(0, 160)}`);
  return petId;
}

async function deletePet(petId) {
  if (!petId) return;
  await fetch(`${SUPABASE_URL}/rest/v1/pets?id=eq.${petId}`, { method: "DELETE", headers: serviceHeaders }).catch(() => {});
}

async function main() {
  // ── A. 纯逻辑单测 ────────────────────────────────────────────
  const jobs = await loadJobs();
  const now = new Date("2026-12-16T12:00:00.000Z");
  const row = (status, when, extra = {}) => ({ status, created_at: when, quota_at: when, deleted_at: null, ...extra });

  assert("A 状态机 queued→processing 合法", jobs.canTransition("queued", "processing"));
  assert("A 状态机 processing→succeeded 合法", jobs.canTransition("processing", "succeeded"));
  assert("A 状态机 succeeded→queued 拒绝", !jobs.canTransition("succeeded", "queued"));
  assert("A 状态机 failed→queued（重试）合法", jobs.canTransition("failed", "queued"));
  assert("A 终态判定", jobs.isTerminal("succeeded") && jobs.isTerminal("failed") && !jobs.isTerminal("queued"));

  const failedOnly = [row("failed", now.toISOString())];
  assert("A 供应商失败不计入配额", jobs.evaluateQuota(failedOnly, now).monthlyUsed === 0);

  const softDeleted = [row("succeeded", now.toISOString(), { deleted_at: now.toISOString() })];
  assert("A 软删记录不计入配额", jobs.evaluateQuota(softDeleted, now).monthlyUsed === 0);

  const twoToday = [row("succeeded", "2026-12-16T01:00:00.000Z"), row("queued", "2026-12-16T02:00:00.000Z")];
  const daily = jobs.evaluateQuota(twoToday, now);
  assert("A 每日 2 次闸门", !daily.allowed && daily.code === "DAILY_LIMIT" && daily.nextAvailableAt === "2026-12-17T00:00:00.000Z",
    `used=${daily.dailyUsed} next=${daily.nextAvailableAt}`);

  const fourThisMonth = [
    row("succeeded", "2026-12-02T10:00:00Z"), row("succeeded", "2026-12-05T10:00:00Z"),
    row("succeeded", "2026-12-10T10:00:00Z"), row("succeeded", "2026-12-15T10:00:00Z"),
  ];
  const monthly = jobs.evaluateQuota(fourThisMonth, now);
  assert("A 每月 4 次闸门", !monthly.allowed && monthly.code === "MONTHLY_LIMIT" && monthly.nextAvailableAt === "2027-01-01T00:00:00.000Z",
    `used=${monthly.monthlyUsed} next=${monthly.nextAvailableAt}`);

  const okQuota = jobs.evaluateQuota([row("succeeded", "2026-12-10T10:00:00Z")], now);
  assert("A 配额内允许", okQuota.allowed && okQuota.dailyUsed === 0 && okQuota.monthlyUsed === 1);

  const activeIdem = [row("queued", now.toISOString(), { id: "g1", idempotency_key: "k1" })];
  const doneIdem = [row("succeeded", now.toISOString(), { id: "g2", idempotency_key: "k1" })];
  assert("A 幂等命中有效任务", jobs.findActiveByIdempotencyKey(activeIdem, "k1")?.id === "g1");
  assert("A 幂等忽略已完成任务", jobs.findActiveByIdempotencyKey(doneIdem, "k1") === null);
  assert("A 幂等无 key 直接放行", jobs.findActiveByIdempotencyKey(activeIdem, null) === null);

  assert("A 重试次数上限", jobs.canRetry(1, 2) && !jobs.canRetry(2, 2));
  assert("A 成本按分辨率/秒计算", Math.abs(jobs.costUsd(0.183481, 5, 7.2) - (0.183481 * 5) / 7.2) < 1e-9);

  // ── B. migration 自洽 ────────────────────────────────────────
  const sqlPath = path.join(ROOT, "supabase/migrations/20261216110000_everpaw_m4_phase3.sql");
  const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, "utf8") : "";
  assert("B migration 文件存在", sql.length > 0);
  assert("B 建独立表 visual_generations", /create table if not exists public\.visual_generations/i.test(sql));
  assert("B 状态约束含五态", /check \(status in \('queued', 'processing', 'succeeded', 'failed', 'canceled'\)\)/i.test(sql));
  assert("B 幂等唯一索引", /unique index if not exists visual_generations_pet_idem_key/i.test(sql));
  assert("B 配额时间戳列 quota_at", /quota_at\s+timestamptz/i.test(sql));
  assert("B 启用 RLS", /alter table public\.visual_generations enable row level security/i.test(sql));
  assert("B 主人策略", /for all\s+to authenticated[\s\S]*owner_id = auth\.uid\(\)/i.test(sql));
  assert("B 源照片联动 set null", /source_media_id[\s\S]*on delete set null/i.test(sql));
  assert("B 不改 pet_media", !/insert into public\.pet_media|alter table public\.pet_media/i.test(sql));

  // ── C. HTTP 禁用态（需 API 服务在跑）──────────────────────────
  if (!SUPABASE_URL || !SERVICE) {
    record("C HTTP 禁用态", "skip", "缺少 Supabase 环境变量");
  } else {
    const token = await ensureUser(TEST_EMAIL);
    const petId = await createLife(token, "Portrait 验收");
    try {
      const anonGet = await api(`/api/lives/${petId}/portrait`);
      assert("C 未登录 401", anonGet.status === 401, `status=${anonGet.status}`);

      const ownerGet = await api(`/api/lives/${petId}/portrait`, {}, token);
      const unavailable = ownerGet.status === 503 && ownerGet.json?.code === "VISUAL_UNAVAILABLE";
      assert("C 主人 GET 返回明确不可用码", unavailable, `status=${ownerGet.status} code=${ownerGet.json?.code}`);
      assert("C 无伪造生成数据", !Array.isArray(ownerGet.json?.generations) || ownerGet.json.generations.length === 0,
        `generations=${ownerGet.json?.generations?.length ?? "n/a"}`);

      const ownerPost = await api(`/api/lives/${petId}/portrait`, {
        method: "POST",
        json: { sourceMediaId: "00000000-0000-0000-0000-000000000000" },
      }, token);
      assert("C 主人 POST 入口禁用", ownerPost.status === 503 && ownerPost.json?.code === "VISUAL_UNAVAILABLE",
        `status=${ownerPost.status} code=${ownerPost.json?.code}`);

      const webhook = await api("/api/webhooks/visual-generation", { method: "POST", json: {} });
      assert("C Webhook 未接入不开放", webhook.status === 404, `status=${webhook.status}`);
    } finally {
      await deletePet(petId);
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
