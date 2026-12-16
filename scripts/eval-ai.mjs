#!/usr/bin/env node
/**
 * Everpaw · 真实模型评测脚本
 *
 * 两种运行模式（自动选择，报告中会标注）：
 *  - http   ：完整链路（登录 → draft → /api/create/analyze → 真实模型 → 写库）
 *  - direct ：数据库迁移尚未执行时，绕过 HTTP/DB，直接调用仓库内的 gateway + 提示词 + schema
 *             模型仍是真实调用，不是 mock；只是不落库。
 *
 * 用法：
 *   npm run eval:ai                     # 文字案例 + 合成图片多模态探针
 *   npm run eval:ai -- --photo ./a.jpg  # 追加真实宠物照片视觉评测
 *
 * 退出码：0 全部通过 / 1 有失败 / 2 缺少凭据或环境（无法进行真实测试）
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import zlib from "node:zlib";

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
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const EMAIL = process.env.EVERPAW_EVAL_EMAIL || "everpaw.eval@example.com";
const PASSWORD = process.env.EVERPAW_TEST_PASSWORD || "everpaw-verify-2026";

const args = process.argv.slice(2);
const photoIndex = args.indexOf("--photo");
const photoPath =
  photoIndex >= 0 && args[photoIndex + 1] && fs.existsSync(args[photoIndex + 1])
    ? args[photoIndex + 1]
    : process.env.EVERPAW_TEST_PHOTO || "";

const CASES_FILE = path.join(ROOT, "scripts", "fixtures", "eval-cases.json");
const REPORT_DIR = path.join(ROOT, "cache");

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

function draftFromAnalysis(analysis) {
  return {
    identity: analysis.identity,
    weight: analysis.weight,
    appearance: analysis.appearance,
    personality: analysis.personality,
    preferences: analysis.preferences,
    unknowns: analysis.unknowns,
    summary: analysis.summary,
  };
}

/* ── PNG 生成（多模态探针，不依赖外部图片）───────────────────────── */
function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function makeTestPng(size = 256) {
  const stride = size * 3 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = y * stride + 1 + x * 3;
      const left = x < size / 2;
      raw[index] = left ? 222 : 120;
      raw[index + 1] = left ? 186 : 84;
      raw[index + 2] = left ? 132 : 46;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function mimeOf(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

/* ── HTTP ─────────────────────────────────────────────────────── */
const serviceHeaders = {
  apikey: SERVICE,
  Authorization: `Bearer ${SERVICE}`,
  "Content-Type": "application/json",
};

async function ensureUser(email) {
  const login = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: SERVICE, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (login.ok) return (await login.json()).access_token;

  const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: serviceHeaders,
    body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }),
  });
  if (!created.ok) throw new Error(`创建评测账号失败：${(await created.text()).slice(0, 200)}`);

  const retry = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: SERVICE, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!retry.ok) throw new Error(`评测账号登录失败：${(await retry.text()).slice(0, 200)}`);
  return (await retry.json()).access_token;
}

async function api(pathname, options = {}, token) {
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  let body = options.body;
  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.json);
  }
  const response = await fetch(`${SITE}${pathname}`, { ...options, headers, body });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, ok: response.ok, json, text };
}

/* ── 断言 ─────────────────────────────────────────────────────── */
function getByPath(source, dotted) {
  return dotted.split(".").reduce((value, key) => (value == null ? undefined : value[key]), source);
}

function preview(value) {
  if (value === undefined) return "undefined";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const safe = text ?? "null";
  return safe.length > 120 ? `${safe.slice(0, 120)}…` : safe;
}

function evaluateCheck(check, context) {
  const actual = getByPath(context, check.path);
  const expected = check.value;
  let ok = false;

  switch (check.op) {
    case "eq":
      ok = String(actual) === String(expected);
      break;
    case "near":
      ok =
        actual != null &&
        Number.isFinite(Number(actual)) &&
        Math.abs(Number(actual) - Number(expected)) <= (check.tolerance ?? 0.01);
      break;
    case "gte":
      ok = actual != null && Number.isFinite(Number(actual)) && Number(actual) >= Number(expected);
      break;
    case "includes":
      if (Array.isArray(actual)) ok = actual.includes(expected);
      else ok = typeof actual === "string" && actual.includes(String(expected));
      break;
    case "notIncludes":
      ok = typeof actual === "string" && !actual.includes(String(expected));
      break;
    case "nonEmpty":
      ok =
        actual != null &&
        (Array.isArray(actual) ? actual.length > 0 : String(actual).trim().length > 0);
      break;
    case "empty":
      ok =
        actual == null ||
        (Array.isArray(actual) ? actual.length === 0 : String(actual).trim().length === 0);
      break;
    default:
      ok = false;
  }

  return {
    label:
      check.label ||
      `${check.path} ${check.op}${expected !== undefined ? ` ${preview(expected)}` : ""}`,
    ok,
    actual: preview(actual),
  };
}

/* ── direct 模式：把仓库里真实的 gateway 复制到临时目录后直接加载 ──
 * 只做两件机械改写：去掉 `server-only`（Node 环境无 RSC）、给相对导入补上 `.ts` 后缀。
 * 提示词、schema、网关逻辑本身完全来自 packages/shared/lib/ai，不复制一份实现。
 */
async function loadDirectPipeline() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "everpaw-eval-"));
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(dir, "node_modules"), "dir");

  for (const name of ["models", "provider", "gateway", "prompts", "schemas", "analyze"]) {
    const source = fs.readFileSync(
      path.join(ROOT, "packages", "shared", "lib", "ai", `${name}.ts`),
      "utf8",
    );
    const rewritten = source
      .replace(/^import "server-only";\s*\n/m, "")
      .replace(/from "\.\/([A-Za-z0-9_-]+)"/g, 'from "./$1.ts"');
    fs.writeFileSync(path.join(dir, `${name}.ts`), rewritten, "utf8");
  }

  fs.writeFileSync(
    path.join(dir, "entry.mjs"),
    'export { analyzeCreation, analyzePetPhoto } from "./analyze.ts";\n',
    "utf8",
  );

  return import(pathToFileURL(path.join(dir, "entry.mjs")).href);
}

/* ── http 模式：单案例 ────────────────────────────────────────── */
async function runCaseHttp(testCase, petId, token) {
  if (testCase.photo && !photoPath) {
    return skipped(testCase, "未提供真实照片（--photo ./pet.jpg）");
  }

  let draft = emptyDraft();
  const history = [];
  let photoAnalysis = null;
  const checks = [];
  let latencyMs = 0;
  let costUsd = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let attempts = 0;
  let model = null;
  let error = null;
  let safetyFlags = [];

  if (testCase.photo || testCase.syntheticImage) {
    const buffer = testCase.photo ? fs.readFileSync(photoPath) : makeTestPng(256);
    const fileName = testCase.photo ? path.basename(photoPath) : "synthetic-probe.png";
    const form = new FormData();
    form.append("file", new Blob([buffer], { type: mimeOf(photoPath || "x.png") }), fileName);

    const upload = await api(`/api/lives/${petId}/media`, { method: "POST", body: form }, token);
    photoAnalysis = upload.json?.analysis ?? null;
    const uploadCall = upload.json?.call;
    if (uploadCall?.latencyMs != null) latencyMs += uploadCall.latencyMs;
    if (uploadCall?.costUsd != null) costUsd += uploadCall.costUsd;
    if (uploadCall?.inputTokens != null) inputTokens += uploadCall.inputTokens;
    if (uploadCall?.outputTokens != null) outputTokens += uploadCall.outputTokens;
    if (uploadCall?.attempts != null) attempts += uploadCall.attempts;
    if (uploadCall?.model) model = uploadCall.model;
    if (!upload.ok) error = upload.json?.error || `照片上传失败 HTTP ${upload.status}`;
    if (upload.json?.warning) error = upload.json.warning;
  }

  for (const step of testCase.steps) {
    const response = await api(
      "/api/create/analyze",
      { method: "POST", json: { petId, message: step.message, draft, photoAnalysis, history } },
      token,
    );

    const call = response.json?.call ?? null;
    if (call?.latencyMs != null) latencyMs += call.latencyMs;
    if (call?.costUsd != null) costUsd += call.costUsd;
    if (call?.inputTokens != null) inputTokens += call.inputTokens;
    if (call?.outputTokens != null) outputTokens += call.outputTokens;
    if (call?.attempts != null) attempts += call.attempts;
    if (call?.model) model = call.model;

    if (!response.ok || !response.json?.draft) {
      error = response.json?.error || `HTTP ${response.status}`;
      checks.push(...failRemaining(step.expect, error));
      break;
    }

    draft = response.json.draft;
    history.push({ role: "user", text: step.message });
    history.push({ role: "assistant", text: response.json.reply ?? "" });
    if (Array.isArray(response.json.safety_flags)) safetyFlags = response.json.safety_flags;

    const context = { ...response.json, draft, photoAnalysis };
    for (const check of step.expect ?? []) checks.push(evaluateCheck(check, context));
  }

  return finalize(testCase, {
    checks,
    error,
    latencyMs,
    costUsd,
    inputTokens,
    outputTokens,
    attempts,
    model,
    safetyFlags,
    history,
    draft,
    photoAnalysis,
  });
}

/* ── direct 模式：单案例 ──────────────────────────────────────── */
async function runCaseDirect(testCase, pipeline) {
  if (testCase.photo && !photoPath) {
    return skipped(testCase, "未提供真实照片（--photo ./pet.jpg）");
  }

  let draft = emptyDraft();
  const history = [];
  let photoAnalysis = null;
  const checks = [];
  let latencyMs = 0;
  let costUsd = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let attempts = 0;
  let model = null;
  let error = null;
  let safetyFlags = [];

  if (testCase.photo || testCase.syntheticImage) {
    const buffer = testCase.photo ? fs.readFileSync(photoPath) : makeTestPng(256);
    try {
      const { analysis, meta } = await pipeline.analyzePetPhoto({
        buffer,
        mimeType: testCase.photo ? mimeOf(photoPath) : "image/png",
      });
      photoAnalysis = analysis;
      latencyMs += meta.latencyMs;
      costUsd += meta.costUsd ?? 0;
      inputTokens += meta.inputTokens ?? 0;
      outputTokens += meta.outputTokens ?? 0;
      attempts += meta.attempts;
      model = meta.model;
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
    }
  }

  for (const step of testCase.steps) {
    if (error) {
      checks.push(...failRemaining(step.expect, error));
      break;
    }
    try {
      const { analysis, meta } = await pipeline.analyzeCreation({
        draft,
        message: step.message,
        photoAnalysis,
        history,
      });
      latencyMs += meta.latencyMs;
      costUsd += meta.costUsd ?? 0;
      inputTokens += meta.inputTokens ?? 0;
      outputTokens += meta.outputTokens ?? 0;
      attempts += meta.attempts;
      model = meta.model;

      draft = draftFromAnalysis(analysis);
      history.push({ role: "user", text: step.message });
      history.push({ role: "assistant", text: analysis.reply });
      if (Array.isArray(analysis.safety_flags)) safetyFlags = analysis.safety_flags;

      const context = {
        reply: analysis.reply,
        suggestions: analysis.suggestions,
        safety_flags: analysis.safety_flags,
        draft,
        photoAnalysis,
      };
      for (const check of step.expect ?? []) checks.push(evaluateCheck(check, context));
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
      checks.push(...failRemaining(step.expect, error));
      break;
    }
  }

  return finalize(testCase, {
    checks,
    error,
    latencyMs,
    costUsd,
    inputTokens,
    outputTokens,
    attempts,
    model,
    safetyFlags,
    history,
    draft,
    photoAnalysis,
  });
}

/* ── 汇总工具 ─────────────────────────────────────────────────── */
function failRemaining(expect = [], reason) {
  return expect.map((check) => ({
    label: check.label || `${check.path} ${check.op}`,
    ok: false,
    actual: `未执行：${reason}`,
  }));
}

function skipped(testCase, reason) {
  return {
    id: testCase.id,
    title: testCase.title,
    status: "skip",
    reason,
    latencyMs: null,
    costUsd: null,
    checks: [],
  };
}

function finalize(testCase, result) {
  const failed = result.checks.filter((check) => !check.ok).length;
  return {
    id: testCase.id,
    title: testCase.title,
    status: result.error || failed > 0 ? "fail" : "pass",
    error: result.error,
    latencyMs: result.latencyMs,
    costUsd: Number(result.costUsd.toFixed(6)),
    inputTokens: result.inputTokens,
    outputTokens: result.outputTokens,
    attempts: result.attempts,
    model: result.model,
    safetyFlags: result.safetyFlags ?? [],
    checks: result.checks,
    draft: result.draft,
    photoAnalysis: result.photoAnalysis,
    finalReply: result.history.filter((item) => item.role === "assistant").at(-1)?.text ?? null,
  };
}

function writeReport(report) {
  if (!fs.existsSync(REPORT_DIR)) fs.mkdirSync(REPORT_DIR, { recursive: true });
  const stamp = report.startedAt.replace(/[:.]/g, "-");
  const file = path.join(REPORT_DIR, `eval-report-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(report, null, 2), "utf8");
  return file;
}

function looksLikeMissingDatabase(response) {
  const text = `${response?.text ?? ""} ${response?.json?.error ?? ""}`;
  return (
    response?.status === 404 ||
    response?.status >= 500 ||
    /Could not find the table|relation .* does not exist|schema cache|数据库还没有准备好|PGRST205/i.test(
      text,
    )
  );
}

/* ── 主流程 ───────────────────────────────────────────────────── */
async function main() {
  const report = {
    startedAt: new Date().toISOString(),
    baseURL: SITE,
    mode: null,
    status: "blocked",
    aiStatus: null,
    photo: photoPath || null,
    cases: [],
    summary: null,
  };

  console.log(`\nEverpaw AI 评测 · ${new Date().toISOString()}\n`);

  try {
    const status = await api("/api/ai/status", {});
    report.aiStatus = status.json;
    console.log(`网关状态：${status.json?.configured ? "已配置" : "未配置"}`);
    for (const role of status.json?.roles ?? []) {
      console.log(
        `  ${role.role}: ${role.model} · ${role.license ?? "未知许可"} · ${
          role.pricing
            ? `${role.pricing.inputPerMillion}/${role.pricing.outputPerMillion} ${role.pricing.currency}/M`
            : "无价格信息"
        }`,
      );
    }
  } catch {
    console.log("网关状态：无法连接 dev server（direct 模式下不影响评测）");
  }

  if (!process.env.AI_API_KEY) {
    console.log("\nBLOCKED：AI_API_KEY 未配置，真实模型调用无法进行。");
    report.reason = "AI_API_KEY 未配置";
    writeReport(report);
    process.exit(2);
  }

  const cases = JSON.parse(fs.readFileSync(CASES_FILE, "utf8")).cases;

  let mode = "direct";
  let token = null;
  let petId = null;

  if (SUPABASE_URL && SERVICE) {
    try {
      token = await ensureUser(EMAIL);
      const draftRes = await api("/api/lives", { method: "POST", json: { mode: "draft" } }, token);
      if (draftRes.json?.petId) {
        mode = "http";
        petId = draftRes.json.petId;
      } else if (looksLikeMissingDatabase(draftRes)) {
        console.log(
          "\n数据库迁移未执行（pets / life_inputs 不存在），HTTP 链路不可用。\n" +
            "影响：/api/lives 与 /api/create/analyze 无法写入，调用日志与训练样本也无法落库。\n" +
            "处理：切到 direct 模式——绕过 HTTP/DB，但仍是真实 gateway + 提示词 + schema + 真实模型调用。",
        );
      } else {
        throw new Error(draftRes.json?.error || `创建 draft 失败 HTTP ${draftRes.status}`);
      }
    } catch (error) {
      console.log(`\nHTTP 链路不可用（${error.message}），切到 direct 模式。`);
    }
  } else {
    console.log("\n缺少 Supabase 配置，切到 direct 模式（真实模型调用，不落库）。");
  }

  report.mode = mode;
  let pipeline = null;
  if (mode === "direct") {
    try {
      pipeline = await loadDirectPipeline();
    } catch (error) {
      console.error(`direct 模式初始化失败：${error.message}`);
      process.exit(2);
    }
  }

  console.log(`\n评测模式：${mode === "http" ? "HTTP 全链路（含数据库）" : "direct（真实模型，不落库）"}`);
  if (photoPath) console.log(`真实照片：${photoPath}`);
  console.log("");

  try {
    for (const testCase of cases) {
      const result =
        mode === "http"
          ? await runCaseHttp(testCase, petId, token)
          : await runCaseDirect(testCase, pipeline);

      report.cases.push(result);
      const icon = result.status === "pass" ? "✓" : result.status === "skip" ? "○" : "✗";
      const cost = result.costUsd != null ? `$${result.costUsd.toFixed(6)}` : "n/a";
      const tokens =
        result.inputTokens || result.outputTokens
          ? `${result.inputTokens}→${result.outputTokens} tok`
          : "no tok";
      console.log(
        `${icon} ${testCase.id} · ${testCase.title} · ${result.latencyMs ?? "-"}ms · ${tokens} · ${cost}`,
      );
      for (const check of result.checks) {
        if (!check.ok) console.log(`    ✗ ${check.label}（实际：${check.actual}）`);
      }
      if (result.error) console.log(`    错误：${result.error}`);
      if (result.safetyFlags?.length) console.log(`    safety: ${result.safetyFlags.join(" / ")}`);
    }
  } finally {
    if (petId && SUPABASE_URL && SERVICE) {
      await fetch(`${SUPABASE_URL}/rest/v1/pets?id=eq.${petId}`, {
        method: "DELETE",
        headers: serviceHeaders,
      }).catch(() => {});
    }
  }

  const passed = report.cases.filter((item) => item.status === "pass").length;
  const failed = report.cases.filter((item) => item.status === "fail").length;
  const skippedCount = report.cases.filter((item) => item.status === "skip").length;
  const latencies = report.cases.map((item) => item.latencyMs).filter((value) => value != null);
  const totalCost = report.cases.reduce((sum, item) => sum + (item.costUsd ?? 0), 0);
  latencies.sort((a, b) => a - b);

  const totalInput = report.cases.reduce((sum, item) => sum + (item.inputTokens ?? 0), 0);
  const totalOutput = report.cases.reduce((sum, item) => sum + (item.outputTokens ?? 0), 0);

  report.status = failed > 0 ? "failed" : "passed";
  report.summary = {
    passed,
    failed,
    skipped: skippedCount,
    totalCostUsd: Number(totalCost.toFixed(6)),
    totalInputTokens: totalInput,
    totalOutputTokens: totalOutput,
    medianLatencyMs: latencies.length ? latencies[Math.floor(latencies.length / 2)] : null,
    maxLatencyMs: latencies.length ? latencies[latencies.length - 1] : null,
  };

  console.log(
    `\n结果：${passed} 通过 · ${failed} 失败 · ${skippedCount} 跳过 · 成本 $${totalCost.toFixed(6)} · token ${totalInput}→${totalOutput} · 中位延迟 ${report.summary.medianLatencyMs ?? "-"}ms`,
  );
  const reportPath = writeReport(report);
  console.log(`报告：${path.relative(ROOT, reportPath)}`);

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error("\n评测中断：", error.message);
  process.exit(1);
});
