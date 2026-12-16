import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { z } from "zod";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(ROOT, "eval", "vision-compare");
const IMG_DIR = path.join(OUT_DIR, "img");
const SOURCE_DIR = process.argv[2] || "/Users/mia/Downloads";
const PHOTOS = ["1.jpg", "2.jpg", "3.jpg", "4.jpg"];

const CNY_PER_USD = 7.2;

const MODELS = [
  {
    id: "plus",
    label: "qwen3-vl-plus（百炼）",
    provider: "阿里云百炼",
    baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen3-vl-plus",
    pricing: { currency: "CNY", input: 1, output: 10 },
  },
  {
    id: "8b",
    label: "Qwen3-VL-8B-Instruct（硅基流动）",
    provider: "硅基流动",
    baseURL: "https://api.siliconflow.cn/v1",
    model: "Qwen/Qwen3-VL-8B-Instruct",
    pricing: { currency: "USD", input: 0.18, output: 0.68 },
  },
];

const envText = fs.readFileSync(path.join(ROOT, ".env.local"), "utf8");

function readEnv(name, { commented = false } = {}) {
  if (commented) {
    const c = new RegExp(`^#\\s*${name}=(.*)$`, "m").exec(envText);
    if (c) return c[1].trim();
    return null;
  }
  const active = new RegExp(`^${name}=(.*)$`, "m").exec(envText);
  return active ? active[1].trim() : null;
}

// 硅基流动为当前生效配置；百炼 key 在注释段里
const KEYS = {
  plus: readEnv("AI_API_KEY", { commented: true }),
  "8b": readEnv("AI_API_KEY"),
};

// 复用项目里真实的提示词与 schema，避免复制粘贴产生偏差
const tmpDir = path.join(OUT_DIR, ".tmp");
fs.mkdirSync(tmpDir, { recursive: true });
for (const [source, out] of [
  ["packages/shared/lib/ai/prompts.ts", "prompts.mjs"],
  ["packages/shared/lib/ai/schemas.ts", "schemas.mjs"],
]) {
  const code = ts.transpileModule(fs.readFileSync(path.join(ROOT, source), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  fs.writeFileSync(path.join(tmpDir, out), code);
}
const { VISION_SYSTEM_PROMPT } = await import(pathToFileURL(path.join(tmpDir, "prompts.mjs")).href);
const { visionAnalysisSchema } = await import(pathToFileURL(path.join(tmpDir, "schemas.mjs")).href);

const USER_PROMPT = "请观察这张宠物照片并输出外貌特征 JSON。";
const jsonSchema = z.toJSONSchema(visionAnalysisSchema, { target: "draft-7", io: "output" });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function extractJson(text) {
  const trimmed = String(text || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error("返回内容不是合法 JSON");
  }
}

function costOf(model, usage) {
  if (!usage) return null;
  const { input, output } = model.pricing;
  const usd =
    model.pricing.currency === "USD"
      ? (usage.prompt_tokens * input + usage.completion_tokens * output) / 1_000_000
      : ((usage.prompt_tokens * input + usage.completion_tokens * output) / 1_000_000) / CNY_PER_USD;
  return Math.round(usd * 1e6) / 1e6;
}

async function callOnce({ model, apiKey, imageDataUrl, mode }) {
  const body = {
    model: model.model,
    messages: [
      { role: "system", content: VISION_SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          { type: "text", text: USER_PROMPT },
          { type: "image_url", image_url: { url: imageDataUrl, detail: "low" } },
        ],
      },
    ],
    temperature: 0.2,
    max_tokens: 900,
  };
  body.response_format =
    mode === "json_schema"
      ? { type: "json_schema", json_schema: { name: "everpaw_vision_analysis", schema: jsonSchema, strict: false } }
      : { type: "json_object" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  const startedAt = Date.now();
  try {
    const response = await fetch(`${model.baseURL}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await response.text();
    const latencyMs = Date.now() - startedAt;
    if (!response.ok) {
      return { ok: false, status: response.status, error: text.slice(0, 400), latencyMs, mode };
    }
    const parsed = JSON.parse(text);
    const content = parsed.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      return { ok: false, status: response.status, error: "空内容", latencyMs, mode };
    }
    return {
      ok: true,
      status: response.status,
      content,
      usage: parsed.usage
        ? { prompt_tokens: parsed.usage.prompt_tokens ?? 0, completion_tokens: parsed.usage.completion_tokens ?? 0 }
        : null,
      latencyMs,
      mode,
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error.name === "AbortError" ? "超时（120s）" : String(error.message || error),
      latencyMs: Date.now() - startedAt,
      mode,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callModel({ model, imageDataUrl }) {
  const apiKey = KEYS[model.id];
  if (!apiKey) {
    return { ok: false, status: 0, error: "缺少 API Key", latencyMs: 0, mode: "-" };
  }

  let attempt = await callOnce({ model, apiKey, imageDataUrl, mode: "json_schema" });
  let modeUsed = "json_schema";

  // json_schema 不被支持时才回退，两个模型共用同一回退规则
  if (!attempt.ok && /response_format|json_schema|unknown|unsupported|invalid/i.test(attempt.error || "")) {
    attempt = await callOnce({ model, apiKey, imageDataUrl, mode: "json_object" });
    modeUsed = "json_object";
  }

  // 402/429/5xx 做有限重试，避免额度抖动被误记成模型失败
  let retries = 0;
  while (!attempt.ok && /402|429|500|502|503|504/.test(String(attempt.status)) && retries < 2) {
    retries += 1;
    await sleep(8000);
    attempt = await callOnce({ model, apiKey, imageDataUrl, mode: modeUsed });
  }

  const result = {
    ok: attempt.ok,
    status: attempt.status,
    latencyMs: attempt.latencyMs,
    mode: modeUsed,
    retries,
    usage: attempt.usage || null,
    costUsd: attempt.ok ? costOf(model, attempt.usage) : null,
    raw: attempt.ok ? attempt.content : null,
    error: attempt.ok ? null : attempt.error,
    parsed: null,
    lang: null,
    schemaValid: false,
    schemaIssues: [],
  };

  if (attempt.ok) {
    try {
      result.parsed = extractJson(attempt.content);
      result.lang = detectLang(result.parsed);
      const check = visionAnalysisSchema.safeParse(result.parsed);
      result.schemaValid = check.success;
      result.schemaIssues = check.success
        ? []
        : check.error.issues.slice(0, 6).map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`);
    } catch (error) {
      result.error = `JSON 解析失败：${String(error.message || error)}`;
    }
  }
  return result;
}

const FIELDS = [
  ["summary", "整体描述", "textgen"],
  ["breed_guess", "品种可能性", "breed"],
  ["breed_confidence", "品种置信度", "num"],
  ["colors", "毛色", "colors"],
  ["face_features", "脸部特征", "textgen"],
  ["ear_features", "耳朵", "textgen"],
  ["eye_features", "眼睛", "textgen"],
  ["body_type", "体型", "textgen"],
  ["coat", "毛发", "textgen"],
  ["distinctive_marks", "独特标记", "marks"],
  ["confidence", "整体置信度", "num"],
];

// 中英双语归一，避免把「red」和「赤色」误判成两个答案
const ALIASES = new Map(
  Object.entries({
    red: "赤色",
    赤: "赤色",
    赤色: "赤色",
    茶色: "赤色",
    橘色: "赤色",
    cream: "奶油白",
    creamwhite: "奶油白",
    奶油白: "奶油白",
    奶油色: "奶油白",
    米白: "奶油白",
    white: "白色",
    白色: "白色",
    black: "黑色",
    黑色: "黑色",
    brown: "棕色",
    棕色: "棕色",
    shibainu: "柴犬",
    shiba: "柴犬",
    柴犬: "柴犬",
  }),
);

function norm(value) {
  const key = String(value ?? "").trim().toLowerCase().replace(/\s+/g, "");
  return ALIASES.get(key) || key;
}

function compareField(kind, a, b) {
  const empty = (v) => (Array.isArray(v) ? v.length === 0 : v === null || v === undefined || v === "");
  if (empty(a) && empty(b)) return { status: "一致（都为空）" };
  if (empty(a) !== empty(b)) return { status: "一方缺失" };
  if (kind === "num") {
    const diff = Math.abs(Number(a) - Number(b));
    return { status: diff < 0.05 ? "一致" : `差异 ${diff.toFixed(2)}` };
  }
  if (kind === "colors" || kind === "breed") {
    const listA = kind === "breed" ? [a] : a;
    const listB = kind === "breed" ? [b] : b;
    const setA = new Set(listA.map(norm));
    const setB = new Set(listB.map(norm));
    const overlap = [...setA].filter((item) => setB.has(item)).length;
    if (overlap === setA.size && overlap === setB.size) return { status: "一致" };
    if (overlap === 0) return { status: "完全不同" };
    return { status: `部分重叠 ${overlap}/${new Set([...setA, ...setB]).size}` };
  }
  // 自然语言字段不做语义等价判断，只标记表述不同
  return { status: "表述不同" };
}

function coatLevels(text) {
  const s = String(text || "").toLowerCase();
  const levels = new Set();
  if (/短|short/.test(s)) levels.add("short");
  if (/中|medium/.test(s)) levels.add("medium");
  if (/长|long/.test(s)) levels.add("long");
  return levels;
}

function detectLang(parsed) {
  const sample = [parsed?.summary, parsed?.breed_guess, parsed?.coat, parsed?.body_type, ...(parsed?.colors || [])]
    .filter(Boolean)
    .join(" ");
  const cjk = (sample.match(/[\u4e00-\u9fff]/g) || []).length;
  const latin = (sample.match(/[A-Za-z]/g) || []).length;
  if (!cjk && !latin) return null;
  return cjk >= latin ? "中文" : "英文";
}

function buildFlags(a, b) {
  const flags = [];
  if (!a?.parsed || !b?.parsed) return ["存在调用失败，无法逐字段对比"];
  const pa = a.parsed;
  const pb = b.parsed;

  const colorsA = new Set((pa.colors || []).map(norm));
  const colorsB = new Set((pb.colors || []).map(norm));
  if (colorsA.size && colorsB.size && ![...colorsA].some((c) => colorsB.has(c))) {
    flags.push("毛色判断完全不一致，至少一方可能认错毛色");
  }

  const breedA = pa.breed_guess ? norm(pa.breed_guess) : null;
  const breedB = pb.breed_guess ? norm(pb.breed_guess) : null;
  if (breedA && breedB && breedA !== breedB) {
    const ca = pa.breed_confidence ?? 0;
    const cb = pb.breed_confidence ?? 0;
    flags.push(
      `品种可能性分歧：${pa.breed_guess}（${ca}） vs ${pb.breed_guess}（${cb}）` +
        (Math.min(ca, cb) < 0.5 ? "，且低置信一方本身不确定" : ""),
    );
  }

  const marksA = (pa.distinctive_marks || []).length;
  const marksB = (pb.distinctive_marks || []).length;
  if ((marksA === 0) !== (marksB === 0)) {
    flags.push(
      `独特标记一方为空一方非空（${marksA} vs ${marksB}），非空一方存在凭空编造的可能，需人工看原图核对`,
    );
  }

  if (pa.coat && pb.coat) {
    const levelsA = coatLevels(pa.coat);
    const levelsB = coatLevels(pb.coat);
    const overlap = [...levelsA].some((level) => levelsB.has(level));
    if (levelsA.size && levelsB.size && !overlap) {
      flags.push(`毛发长度判断冲突：「${pa.coat}」 vs 「${pb.coat}」，需对照原图判断哪一方更接近`);
    }
  }

  if (!pa.summary !== !pb.summary) {
    flags.push("整体描述一方为空（null），另一方有输出");
  }

  if (Math.abs((pa.confidence ?? 0) - (pb.confidence ?? 0)) > 0.3) {
    flags.push(`整体置信度差异较大：${pa.confidence} vs ${pb.confidence}`);
  }
  return flags;
}

const esc = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

function fmtField(kind, value) {
  if (value === null || value === undefined || value === "") return '<span class="nil">null</span>';
  if (Array.isArray(value)) {
    if (value.length === 0) return '<span class="nil">[]</span>';
    return esc(value.join("、"));
  }
  return esc(value);
}

fs.mkdirSync(IMG_DIR, { recursive: true });

const images = [];
for (const name of PHOTOS) {
  const from = path.join(SOURCE_DIR, name);
  const buffer = fs.readFileSync(from);
  const to = path.join(IMG_DIR, name);
  fs.copyFileSync(from, to);
  images.push({
    name,
    relPath: `img/${name}`,
    bytes: buffer.length,
    sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
    dataUrl: `data:image/jpeg;base64,${buffer.toString("base64")}`,
  });
}

console.log(`图片：${images.length} 张，提示词与 schema 均复用项目源码`);
const RENDER_ONLY = process.argv.includes("--render-only");
const priorReport = RENDER_ONLY
  ? JSON.parse(fs.readFileSync(path.join(OUT_DIR, "results.json"), "utf8"))
  : null;
const results = [];
for (const image of images) {
  const row = {
    image: { name: image.name, relPath: image.relPath, bytes: image.bytes, sha256: image.sha256 },
    calls: {},
  };
  if (priorReport) {
    // 只重算差异与页面，不重新调用模型
    row.calls = priorReport.images.find((item) => item.image.name === image.name).calls;
    for (const call of Object.values(row.calls)) {
      if (call?.parsed && !call.lang) call.lang = detectLang(call.parsed);
    }
  } else {
    for (const model of MODELS) {
      process.stdout.write(`  ${image.name} · ${model.label} ... `);
      const call = await callModel({ model, imageDataUrl: image.dataUrl });
      row.calls[model.id] = call;
      console.log(
        call.ok
          ? `ok ${call.latencyMs}ms ${call.usage?.prompt_tokens}→${call.usage?.completion_tokens} tok $${call.costUsd}`
          : `失败 ${call.status} ${String(call.error).slice(0, 80)}`,
      );
      await sleep(1200);
    }
  }
  const a = row.calls.plus;
  const b = row.calls["8b"];
  row.diff = FIELDS.map(([key, label, kind]) => ({
    key,
    label,
    kind,
    a: a.parsed?.[key] ?? null,
    b: b.parsed?.[key] ?? null,
    ...compareField(kind, a.parsed?.[key] ?? null, b.parsed?.[key] ?? null),
  }));
  row.flags = buildFlags(a, b);
  results.push(row);
}

const totals = MODELS.map((model) => {
  const calls = results.map((r) => r.calls[model.id]).filter((c) => c.ok);
  return {
    id: model.id,
    label: model.label,
    ok: calls.length,
    total: results.length,
    medianLatencyMs: (() => {
      const list = calls.map((c) => c.latencyMs).sort((x, y) => x - y);
      if (!list.length) return null;
      const mid = Math.floor(list.length / 2);
      return list.length % 2 ? list[mid] : Math.round((list[mid - 1] + list[mid]) / 2);
    })(),
    inputTokens: calls.reduce((sum, c) => sum + (c.usage?.prompt_tokens || 0), 0),
    outputTokens: calls.reduce((sum, c) => sum + (c.usage?.completion_tokens || 0), 0),
    costUsd: Math.round(calls.reduce((sum, c) => sum + (c.costUsd || 0), 0) * 1e6) / 1e6,
    schemaValid: calls.filter((c) => c.schemaValid).length,
  };
});

const report = {
  generatedAt: priorReport?.generatedAt ?? new Date().toISOString(),
  prompt: { system: VISION_SYSTEM_PROMPT, user: USER_PROMPT },
  responseFormat: jsonSchema,
  models: MODELS.map(({ id, label, model, baseURL, pricing }) => ({ id, label, model, baseURL, pricing })),
  totals,
  images: results,
};

fs.writeFileSync(path.join(OUT_DIR, "results.json"), JSON.stringify(report, null, 2));

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Everpaw · 视觉模型对比（qwen3-vl-plus vs Qwen3-VL-8B）</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif; background: #f6f5f2; color: #1f1d1a; line-height: 1.6; }
  header { padding: 32px 28px 20px; background: #1f1d1a; color: #f6f5f2; }
  header h1 { margin: 0 0 6px; font-size: 22px; letter-spacing: .2px; }
  header p { margin: 0; font-size: 13px; color: #b9b3a9; }
  main { padding: 24px 28px 60px; max-width: 1400px; margin: 0 auto; }
  .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; margin-bottom: 26px; }
  .card { background: #fff; border: 1px solid #e4e0d8; border-radius: 12px; padding: 14px 16px; }
  .card h3 { margin: 0 0 8px; font-size: 14px; }
  .kv { display: flex; justify-content: space-between; font-size: 12.5px; padding: 2px 0; color: #4b463f; }
  .kv b { font-weight: 600; color: #1f1d1a; font-variant-numeric: tabular-nums; }
  .note { font-size: 12px; color: #6b655c; margin: 0 0 24px; }
  section.shot { background: #fff; border: 1px solid #e4e0d8; border-radius: 14px; margin-bottom: 26px; overflow: hidden; }
  .shot-head { display: flex; gap: 10px; align-items: baseline; padding: 14px 18px; border-bottom: 1px solid #eee9e0; }
  .shot-head h2 { margin: 0; font-size: 16px; }
  .shot-head span { font-size: 12px; color: #8a8378; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .shot-body { display: grid; grid-template-columns: minmax(260px, 360px) 1fr; gap: 18px; padding: 18px; }
  .shot-body img { width: 100%; border-radius: 10px; border: 1px solid #e4e0d8; display: block; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .col { border: 1px solid #e9e4db; border-radius: 10px; padding: 12px 14px; background: #fcfbf9; }
  .col h4 { margin: 0 0 4px; font-size: 13.5px; }
  .meta { font-size: 11.5px; color: #7a746a; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; margin-bottom: 10px; }
  .row { display: grid; grid-template-columns: 92px 1fr; gap: 8px; font-size: 12.8px; padding: 4px 0; border-top: 1px dashed #ece7de; }
  .row:first-of-type { border-top: 0; }
  .row dt { color: #8a8378; margin: 0; }
  .row dd { margin: 0; }
  .nil { color: #b3aca1; font-style: italic; }
  details { margin-top: 10px; }
  summary { cursor: pointer; font-size: 12px; color: #6b655c; }
  pre { white-space: pre-wrap; word-break: break-word; background: #1f1d1a; color: #e8e2d7; padding: 12px; border-radius: 8px; font-size: 11.5px; line-height: 1.55; max-height: 380px; overflow: auto; }
  .diff { padding: 0 18px 18px; }
  .diff h4 { margin: 0 0 8px; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th, td { text-align: left; vertical-align: top; padding: 6px 8px; border-bottom: 1px solid #eee9e0; }
  th { color: #8a8378; font-weight: 500; }
  .st { white-space: nowrap; font-size: 11.5px; padding: 1px 7px; border-radius: 999px; border: 1px solid #ddd6ca; color: #5d574e; }
  .st.same { background: #eef5ee; border-color: #cfe3cf; color: #3d6b3d; }
  .st.diff0 { background: #fbeeee; border-color: #eccfcf; color: #8c3b3b; }
  .st.part { background: #fdf5e6; border-color: #ecd9b7; color: #7c6026; }
  .flags { padding: 0 18px 18px; }
  .flags h4 { margin: 0 0 6px; font-size: 13px; }
  .flags li { font-size: 12.5px; color: #7a3f2f; margin: 3px 0; }
  .err { color: #8c3b3b; font-size: 12.5px; }
  footer { font-size: 12px; color: #8a8378; padding: 0 28px 40px; max-width: 1400px; margin: 0 auto; }
  @media (max-width: 860px) { .shot-body { grid-template-columns: 1fr; } .cols { grid-template-columns: 1fr; } }
</style>
</head>
<body>
<header>
  <h1>Everpaw · 宠物照片视觉对比</h1>
  <p>同一批图片 · 同一 system prompt · 同一 JSON Schema · 同一预处理（原始 JPEG 直传 data URL，detail=low）· 生成于 ${esc(report.generatedAt)}</p>
</header>
<main>
  <div class="summary">
    ${totals
      .map(
        (t) => `<div class="card">
      <h3>${esc(t.label)}</h3>
      <div class="kv"><span>成功 / 总数</span><b>${t.ok}/${t.total}</b></div>
      <div class="kv"><span>中位延迟</span><b>${t.medianLatencyMs ?? "-"} ms</b></div>
      <div class="kv"><span>token 输入 → 输出</span><b>${t.inputTokens} → ${t.outputTokens}</b></div>
      <div class="kv"><span>合计成本</span><b>$${t.costUsd}</b></div>
      <div class="kv"><span>Schema 通过</span><b>${t.schemaValid}/${t.ok}</b></div>
    </div>`,
      )
      .join("")}
  </div>
  <p class="note">说明：两个模型使用完全相同的请求体（除 model / endpoint / key 外），图片只以 base64 data URL 直接发给模型 API，未上传到 Supabase Storage，也未写入任何业务表。模型原文按返回内容原样展示，未改写。</p>
  <p class="note">token 口径不同：百炼把图片折算成 image tokens（本批 2,851–3,210/张），硅基流动只报 487/张；因此金额对比以各自平台计费为准，不要用 token 数直接横比。</p>
  ${results
    .map((row, index) => {
      const cols = MODELS.map((model) => {
        const call = row.calls[model.id];
        if (!call.ok) {
          return `<div class="col"><h4>${esc(model.label)}</h4><div class="meta">${call.status} · ${call.latencyMs}ms · ${call.mode}</div><p class="err">调用失败：${esc(String(call.error).slice(0, 300))}</p></div>`;
        }
        const parsed = call.parsed || {};
        return `<div class="col">
        <h4>${esc(model.label)}</h4>
        <div class="meta">${call.latencyMs}ms · ${call.usage?.prompt_tokens}→${call.usage?.completion_tokens} tok · $${call.costUsd} · ${call.mode}${call.lang ? ` · 输出${call.lang}` : ""}${call.schemaValid ? "" : " · Schema 未通过"}</div>
        <dl class="rows">
          ${FIELDS.map(([key, label, kind]) => `<div class="row"><dt>${esc(label)}</dt><dd>${fmtField(kind, parsed[key])}</dd></div>`).join("")}
        </dl>
        <details><summary>原始 JSON（未加工）</summary><pre>${esc(call.raw)}</pre></details>
      </div>`;
      }).join("");

      const diffRows = row.diff
        .map((d) => {
          const cls = d.status.startsWith("一致") ? "same" : d.status.startsWith("部分") ? "part" : "diff0";
          const fmt = (v) => (Array.isArray(v) ? (v.length ? v.join("、") : "[]") : v === null || v === undefined || v === "" ? "null" : String(v));
          return `<tr><td>${esc(d.label)}</td><td>${esc(fmt(d.a))}</td><td>${esc(fmt(d.b))}</td><td><span class="st ${cls}">${esc(d.status)}</span></td></tr>`;
        })
        .join("");

      return `<section class="shot">
      <div class="shot-head"><h2>图 ${index + 1} · ${esc(row.image.name)}</h2><span>${row.image.bytes} bytes · sha256 ${esc(row.image.sha256.slice(0, 12))}…</span></div>
      <div class="shot-body">
        <img src="${esc(row.image.relPath)}" alt="${esc(row.image.name)}" />
        <div class="cols">${cols}</div>
      </div>
      <div class="diff">
        <h4>逐字段差异（左：plus，右：8B）</h4>
        <table><thead><tr><th>字段</th><th>qwen3-vl-plus</th><th>Qwen3-VL-8B</th><th>状态</th></tr></thead><tbody>${diffRows}</tbody></table>
      </div>
      <div class="flags"><h4>需要注意</h4><ul>${row.flags.map((f) => `<li>${esc(f)}</li>`).join("")}</ul></div>
    </section>`;
    })
    .join("")}
</main>
<footer>数据源：eval/vision-compare/results.json · 图片仅本机保存于 eval/vision-compare/img/</footer>
</body>
</html>`;

fs.writeFileSync(path.join(OUT_DIR, "report.html"), html);

console.log("\n汇总：");
for (const t of totals) {
  console.log(
    `  ${t.label}: ${t.ok}/${t.total} 成功 · 中位 ${t.medianLatencyMs ?? "-"}ms · ${t.inputTokens}→${t.outputTokens} tok · $${t.costUsd} · schema ${t.schemaValid}/${t.ok}`,
  );
}
console.log(`\n报告：${path.join(OUT_DIR, "report.html")}`);
