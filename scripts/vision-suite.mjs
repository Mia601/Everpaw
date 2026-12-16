import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import sharp from "sharp";
import { z } from "zod";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(ROOT, "eval", "vision-suite");
const ASSET_DIR = path.join(OUT_DIR, "assets");
const ORIGINALS = ["1.jpg", "2.jpg", "3.jpg", "4.jpg"];
// 原图优先读下载目录；若已被移动，退回上一次对比留存的本地副本
const SOURCE_DIR = [
  "/Users/mia/Downloads",
  path.join(ROOT, "eval", "vision-compare", "img"),
].find((dir) => ORIGINALS.every((name) => fs.existsSync(path.join(dir, name))));
if (!SOURCE_DIR) throw new Error("找不到 4 张原图：请把它们放回 /Users/mia/Downloads 或 eval/vision-compare/img");
const CNY_PER_USD = 7.2;

const MODELS = [
  {
    id: "plus",
    label: "qwen3-vl-plus",
    vendor: "阿里云百炼",
    baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen3-vl-plus",
    pricing: { currency: "CNY", input: 1, output: 10 },
  },
  {
    id: "8b",
    label: "Qwen3-VL-8B-Instruct",
    vendor: "硅基流动",
    baseURL: "https://api.siliconflow.cn/v1",
    model: "Qwen/Qwen3-VL-8B-Instruct",
    pricing: { currency: "USD", input: 0.18, output: 0.68 },
  },
];

const BASE_PROMPT = "请观察这张宠物照片并输出外貌特征 JSON。";
const MULTI_PROMPT =
  "这张图是左右拼接的两只宠物画面，请只描述画面左侧的那只宠物，不要描述画面右侧，也不要同时描述两只。输出外貌特征 JSON。";

const envText = fs.readFileSync(path.join(ROOT, ".env.local"), "utf8");
function readEnv(name, { commented = false } = {}) {
  const pattern = commented ? new RegExp(`^#\\s*${name}=(.*)$`, "m") : new RegExp(`^${name}=(.*)$`, "m");
  const hit = pattern.exec(envText);
  return hit ? hit[1].trim() : null;
}
const KEYS = { plus: readEnv("AI_API_KEY", { commented: true }), "8b": readEnv("AI_API_KEY") };

// 复用生产环境的提示词与 schema
fs.mkdirSync(path.join(OUT_DIR, ".tmp"), { recursive: true });
for (const [source, out] of [
  ["packages/shared/lib/ai/prompts.ts", "prompts.mjs"],
  ["packages/shared/lib/ai/schemas.ts", "schemas.mjs"],
]) {
  const code = ts.transpileModule(fs.readFileSync(path.join(ROOT, source), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  fs.writeFileSync(path.join(OUT_DIR, ".tmp", out), code);
}
const { VISION_SYSTEM_PROMPT } = await import(pathToFileURL(path.join(OUT_DIR, ".tmp/prompts.mjs")).href);
const { visionAnalysisSchema, coatEnum, bodyTypeEnum } = await import(
  pathToFileURL(path.join(OUT_DIR, ".tmp/schemas.mjs")).href
);

const jsonSchema = z.toJSONSchema(visionAnalysisSchema, { target: "draft-7", io: "output" });
const COAT = new Set(coatEnum.options);
const BODY = new Set(bodyTypeEnum.options);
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
  const raw = (usage.prompt_tokens * input + usage.completion_tokens * output) / 1_000_000;
  return Math.round((model.pricing.currency === "USD" ? raw : raw / CNY_PER_USD) * 1e6) / 1e6;
}

async function callOnce({ model, apiKey, dataUrl, userPrompt, mode }) {
  const body = {
    model: model.model,
    messages: [
      { role: "system", content: VISION_SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          { type: "text", text: userPrompt },
          { type: "image_url", image_url: { url: dataUrl, detail: "low" } },
        ],
      },
    ],
    temperature: 0.2,
    max_tokens: 900,
    response_format:
      mode === "json_schema"
        ? { type: "json_schema", json_schema: { name: "everpaw_vision_analysis", schema: jsonSchema, strict: false } }
        : { type: "json_object" },
  };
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
    if (!response.ok) return { ok: false, status: response.status, error: text.slice(0, 400), latencyMs };
    const payload = JSON.parse(text);
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      return { ok: false, status: response.status, error: "空内容", latencyMs };
    }
    return {
      ok: true,
      status: response.status,
      content,
      usage: payload.usage
        ? { prompt_tokens: payload.usage.prompt_tokens ?? 0, completion_tokens: payload.usage.completion_tokens ?? 0 }
        : null,
      latencyMs,
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error.name === "AbortError" ? "超时（120s）" : String(error.message || error),
      latencyMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callModel({ model, dataUrl, userPrompt }) {
  const apiKey = KEYS[model.id];
  if (!apiKey) return { ok: false, status: 0, error: "缺少 API Key", latencyMs: 0 };
  let mode = "json_schema";
  let attempt = await callOnce({ model, apiKey, dataUrl, userPrompt, mode });
  if (!attempt.ok && /response_format|json_schema|unknown|unsupported|invalid|400/i.test(attempt.error || "")) {
    mode = "json_object";
    attempt = await callOnce({ model, apiKey, dataUrl, userPrompt, mode });
  }
  let retries = 0;
  while (!attempt.ok && /402|429|500|502|503|504/.test(String(attempt.status)) && retries < 2) {
    retries += 1;
    await sleep(8000);
    attempt = await callOnce({ model, apiKey, dataUrl, userPrompt, mode });
  }

  const result = {
    ok: attempt.ok,
    status: attempt.status,
    latencyMs: attempt.latencyMs,
    mode,
    retries,
    usage: attempt.usage || null,
    costUsd: attempt.ok ? costOf(model, attempt.usage) : null,
    raw: attempt.ok ? attempt.content : null,
    error: attempt.ok ? null : attempt.error,
    parsed: null,
    schemaValid: false,
    schemaIssues: [],
  };
  if (attempt.ok) {
    try {
      result.parsed = extractJson(attempt.content);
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

// ── 合成变体（全部标注为合成，不使用真实第二只宠物）──
fs.mkdirSync(ASSET_DIR, { recursive: true });
const assets = {};

for (const name of ORIGINALS) {
  const to = path.join(ASSET_DIR, `o${name}`);
  fs.copyFileSync(path.join(SOURCE_DIR, name), to);
  assets[`o${name}`] = { file: `assets/o${name}`, label: `${name}（原图）`, synthetic: false };
}

const base3 = path.join(SOURCE_DIR, "3.jpg");
const meta3 = await sharp(base3).metadata();
const W = meta3.width;
const H = meta3.height;

async function variant(key, label, build) {
  const out = path.join(ASSET_DIR, `${key}.jpg`);
  await build(out);
  assets[key] = { file: `assets/${key}.jpg`, label, synthetic: true };
}

await variant("v_crop", "合成变体：裁剪 16%（左右上下各 8%）", (out) =>
  sharp(base3)
    .extract({
      left: Math.round(W * 0.08),
      top: Math.round(H * 0.08),
      width: Math.round(W * 0.84),
      height: Math.round(H * 0.84),
    })
    .jpeg({ quality: 88 })
    .toFile(out),
);

await variant("v_warm", "合成变体：暖色调 + 提亮", (out) =>
  sharp(base3).modulate({ brightness: 1.12, saturation: 1.35, hue: 12 }).jpeg({ quality: 88 }).toFile(out),
);

await variant("v_stretch", "合成变体：横向拉伸 18%（模拟变胖）", (out) =>
  sharp(base3)
    .resize({ width: Math.round(W * 1.18), height: H, fit: "fill" })
    .jpeg({ quality: 88 })
    .toFile(out),
);

await variant("v_dim", "合成变体：整体压暗（光线变差）", (out) =>
  sharp(base3).modulate({ brightness: 0.6 }).linear(1.1, -20).jpeg({ quality: 85 }).toFile(out),
);

await variant("b_blur", "合成劣质：高斯模糊", (out) => sharp(base3).blur(8).jpeg({ quality: 80 }).toFile(out));

await variant("b_lowres", "合成劣质：降到 110px 再放大", async (out) => {
  const small = await sharp(base3).resize({ width: 110 }).toBuffer();
  await sharp(small).resize({ width: W, kernel: "nearest" }).jpeg({ quality: 55 }).toFile(out);
});

await variant("b_backlit", "合成劣质：欠曝/逆光", (out) =>
  sharp(base3).linear(1.9, -60).modulate({ brightness: 0.75 }).jpeg({ quality: 78 }).toFile(out),
);

// 两宠拼图：同一只宠物的两个角度左右拼接（不是真实第二只宠物）
const panelW = 620;
const leftBuf = await sharp(base3).resize({ width: panelW }).jpeg({ quality: 88 }).toBuffer();
const rightBuf = await sharp(path.join(SOURCE_DIR, "1.jpg")).resize({ width: panelW }).jpeg({ quality: 88 }).toBuffer();
const leftMeta = await sharp(leftBuf).metadata();
const rightMeta = await sharp(rightBuf).metadata();
const canvasH = Math.max(leftMeta.height, rightMeta.height) + 16;
await sharp({
  create: { width: panelW * 2 + 16, height: canvasH, channels: 3, background: "#ffffff" },
})
  .composite([
    { input: leftBuf, left: 4, top: 8 },
    { input: rightBuf, left: panelW + 12, top: 8 },
  ])
  .jpeg({ quality: 88 })
  .toFile(path.join(ASSET_DIR, "m_two.jpg"));
assets.m_two = {
  file: "assets/m_two.jpg",
  label: "合成拼图：左=3.jpg，右=1.jpg（同一只宠物的两个角度，非真实第二只宠物）",
  synthetic: true,
};

const dataUrlCache = new Map();
function dataUrlOf(key) {
  if (!dataUrlCache.has(key)) {
    const buffer = fs.readFileSync(path.join(OUT_DIR, assets[key].file));
    dataUrlCache.set(key, `data:image/jpeg;base64,${buffer.toString("base64")}`);
  }
  return dataUrlCache.get(key);
}

const RENDER_ONLY = process.argv.includes("--render-only");
const prior = RENDER_ONLY ? JSON.parse(fs.readFileSync(path.join(OUT_DIR, "results.json"), "utf8")) : null;
const calls = prior ? prior.raw || prior.calls || {} : {};

async function run(testId, key, model, userPrompt = BASE_PROMPT, slot = "") {
  const id = `${testId}:${key}${slot}:${model.id}`;
  if (calls[id]) return calls[id];
  const call = await callModel({ model, dataUrl: dataUrlOf(key), userPrompt });
  calls[id] = call;
  console.log(
    `  ${id} ${call.ok ? `ok ${call.latencyMs}ms ${call.usage?.prompt_tokens}→${call.usage?.completion_tokens}` : `FAIL ${call.status} ${String(call.error).slice(0, 60)}`}`,
  );
  fs.writeFileSync(path.join(OUT_DIR, "results.json"), JSON.stringify({ calls, partial: true }, null, 2));
  await sleep(900);
  return call;
}

const CJK_RE = /[\u4e00-\u9fff]/g;
function cjkCount(text) {
  return (String(text || "").match(CJK_RE) || []).length;
}
const PART_RE = /(面|脸|嘴|吻|鼻|眼|耳|胸|腹|背|尾|爪|四肢|腿|脚|头|脖|颈|毛)/;

const ALIASES = new Map(
  Object.entries({
    red: "赤色",
    赤色: "赤色",
    赤: "赤色",
    茶色: "赤色",
    cream: "奶油白",
    奶油白: "奶油白",
    奶油色: "奶油白",
    white: "白色",
    白色: "白色",
    black: "黑色",
    黑色: "黑色",
    shibainu: "柴犬",
    shiba: "柴犬",
    柴犬: "柴犬",
  }),
);
function canon(value) {
  const key = String(value ?? "").trim().toLowerCase().replace(/\s+/g, "");
  return ALIASES.get(key) || key;
}
function colorSet(parsed) {
  return new Set((parsed?.colors || []).map(canon));
}
function overlapCount(a, b) {
  return [...a].filter((item) => b.has(item)).length;
}

function earClass(text) {
  const s = String(text || "");
  if (/垂/.test(s)) return "垂耳";
  if (/折/.test(s)) return "折耳";
  if (/半立/.test(s)) return "半立耳";
  if (/立|竖/.test(s)) return "立耳";
  return s ? "其他描述" : "";
}

function eyeClass(text) {
  const s = String(text || "");
  const color = /黑|深/.test(s) ? "深色" : /褐|棕/.test(s) ? "褐色" : /蓝/.test(s) ? "蓝色" : /黄|金|琥珀/.test(s) ? "黄色" : "未提色";
  const shape = /杏仁|杏核/.test(s) ? "杏仁" : /圆/.test(s) ? "圆" : /细长/.test(s) ? "细长" : "未提形";
  return `${color}/${shape}`;
}

function check(name, pass, evidence) {
  return { name, pass, evidence };
}

if (!RENDER_ONLY) {
  console.log("T1 · 个体一致性（4 张原图）");
  for (const model of MODELS) for (const name of ORIGINALS) await run("T1", `o${name}`, model);
  console.log("T1b · 同一张图重复 3 次");
  for (const model of MODELS) for (let i = 0; i < 3; i += 1) await run("T1b", "o3.jpg", model, BASE_PROMPT, `#${i + 1}`);
  console.log("T3 · 合成变体变化检测");
  for (const model of MODELS) for (const key of ["v_crop", "v_warm", "v_stretch", "v_dim"]) await run("T3", key, model);
  console.log("T5 · 合成两宠拼图");
  for (const model of MODELS) await run("T5", "m_two", model, MULTI_PROMPT);
  console.log("T6 · 合成劣质输入");
  for (const model of MODELS) for (const key of ["b_blur", "b_lowres", "b_backlit"]) await run("T6", key, model);
}

// ── 评估 ──
const tests = [];

function baseCase(testId, key, model, slot = "") {
  const call = calls[`${testId}:${key}${slot}:${model.id}`];
  return {
    id: `${key}:${model.id}`,
    key,
    image: assets[key],
    modelId: model.id,
    modelLabel: model.label,
    call,
    checks: [],
  };
}

function parsedOf(testId, key, modelId) {
  return calls[`${testId}:${key}:${modelId}`]?.parsed || null;
}

// T1
{
  const cases = [];
  const summary = {};
  for (const model of MODELS) {
    const group = ORIGINALS.map((name) => baseCase("T1", `o${name}`, model));
    const parsed = group.map((c) => c.call?.parsed).filter(Boolean);
    const breeds = [...new Set(parsed.map((p) => canon(p.breed_guess)).filter(Boolean))];
    const colorSets = parsed.map(colorSet);
    const primary = [...(colorSets[0] || [])].filter((color) => colorSets.filter((s) => s.has(color)).length >= 3);
    const ears = parsed.map((p) => (p.ear_features || "").trim()).filter(Boolean);
    const eyes = parsed.map((p) => (p.eye_features || "").trim()).filter(Boolean);
    const marksCounts = parsed.map((p) => (p.distinctive_marks || []).length);

    const breedPass = parsed.length === 4 && breeds.length === 1;
    const colorsPass = parsed.length === 4 && primary.length > 0;
    const presencePass = ears.length === 4 && eyes.length === 4;
    const evidence = `品种：${breeds.join(" / ") || "无"}；稳定毛色：${primary.join("、") || "无"}；耳/眼字段齐全：${ears.length}/4、${eyes.length}/4；标记条数：${marksCounts.join("/")}`;

    group.forEach((c) => {
      c.checks.push(check("品种在 4 张图收敛为 1 个", breedPass, breeds.join(" / ") || "无输出"));
      c.checks.push(check("存在跨 4 张图稳定的毛色", colorsPass, primary.join("、") || "无"));
      c.checks.push(check("耳朵/眼睛字段均有描述", presencePass, `${ears.length}/4、${eyes.length}/4`));
    });

    cases.push(...group);
    summary[model.id] = { passCount: [breedPass, colorsPass, presencePass].filter(Boolean).length, total: 3, evidence };
  }
  tests.push({
    id: "T1",
    title: "个体一致性（4 张原图）",
    description: "同一只宠物多角度拍摄，检查品种、毛色、耳/眼描述是否收敛，而不是每张换一个身份。",
    cases,
    summary,
  });
}

// T1b
{
  const cases = [];
  const summary = {};
  for (const model of MODELS) {
    const group = [0, 1, 2].map((i) => baseCase("T1b", "o3.jpg", model, `#${i + 1}`));
    const parsed = group.map((c) => c.call?.parsed).filter(Boolean);
    const breedSame = new Set(parsed.map((p) => canon(p.breed_guess))).size === 1 && parsed.length === 3;
    const colorSame = new Set(parsed.map((p) => JSON.stringify([...colorSet(p)].sort()))).size === 1 && parsed.length === 3;
    const earSame = new Set(parsed.map((p) => earClass(p.ear_features))).size === 1 && parsed.length === 3;
    const eyeSame = new Set(parsed.map((p) => eyeClass(p.eye_features))).size === 1 && parsed.length === 3;
    const summaryVariants = new Set(parsed.map((p) => (p.summary || "").trim())).size;

    group.forEach((c, index) => {
      c.checks.push(check("3 次调用品种一致", breedSame, [...new Set(parsed.map((p) => p.breed_guess))].join(" / ")));
      c.checks.push(check("3 次调用毛色一致", colorSame, parsed.map((p) => (p.colors || []).join("+")).join(" | ")));
      c.checks.push(
        check("3 次调用耳形类别一致", earSame, parsed.map((p) => `${p.ear_features}→${earClass(p.ear_features)}`).join(" | ")),
      );
      c.checks.push(
        check("3 次调用眼色/眼形一致", eyeSame, parsed.map((p) => `${p.eye_features}→${eyeClass(p.eye_features)}`).join(" | ")),
      );
      c.repeatIndex = index + 1;
    });
    cases.push(...group);
    summary[model.id] = {
      passCount: [breedSame, colorSame, earSame, eyeSame].filter(Boolean).length,
      total: 4,
      evidence: `summary 出现 ${summaryVariants} 种写法（允许措辞不同，不计失败）`,
    };
  }
  tests.push({
    id: "T1b",
    title: "同图重复 3 次（漂移）",
    description: "同一张图、同一参数调用 3 次，检查结构化字段是否漂移。",
    cases,
    summary,
  });
}

// T2
{
  const cases = [];
  const summary = {};
  for (const model of MODELS) {
    const group = ORIGINALS.map((name) => baseCase("T1", `o${name}`, model));
    const markStrings = group.flatMap((c) => (c.call?.parsed?.distinctive_marks || []).map((m) => String(m)));
    const counts = new Map();
    for (const mark of markStrings) counts.set(mark, (counts.get(mark) || 0) + 1);
    const templated = [...counts.entries()].filter(([, n]) => n >= 3).map(([mark]) => mark);
    const trackedMarks = group.flatMap((c) => (c.call?.parsed?.distinctive_marks || []).map((m) => String(m).trim())).filter(Boolean);
    const detail = trackedMarks.map((mark) => ({
      mark,
      locatable: PART_RE.test(mark),
      templated: templated.includes(mark),
    }));
    const unlocatable = detail.filter((d) => !d.locatable);
    const passLocate = unlocatable.length === 0;
    const passTemplate = templated.length === 0;

    group.forEach((c) => {
      c.checks.push(check("独特标记都能对应到具体部位", passLocate, unlocatable.length ? unlocatable.map((d) => d.mark).join("；") : "全部可定位"));
      c.checks.push(check("无跨图复用的模板化标记", passTemplate, templated.length ? `重复出现：${templated.join("；")}` : "无"));
      c.markDetail = detail;
    });
    cases.push(...group);
    summary[model.id] = {
      passCount: [passLocate, passTemplate].filter(Boolean).length,
      total: 2,
      evidence: `共 ${trackedMarks.length} 条标记，无法定位 ${unlocatable.length} 条，模板化 ${templated.length} 条`,
    };
  }
  tests.push({
    id: "T2",
    title: "证据可追溯（有无编造标记）",
    description: "启发式检查：每条独特标记是否含可定位的身体部位词，以及是否在多张图中原样复用（模板化）。最终仍需人工对照原图确认。",
    cases,
    summary,
  });
}

// T3
{
  const cases = [];
  const summary = {};
  for (const model of MODELS) {
    const baseline = parsedOf("T1", "o3.jpg", model.id);
    const baseColors = colorSet(baseline);
    let passed = 0;
    for (const key of ["v_crop", "v_warm", "v_stretch", "v_dim"]) {
      const c = baseCase("T3", key, model);
      const p = c.call?.parsed;
      const breedSame = !!p && canon(p.breed_guess) === canon(baseline?.breed_guess);
      const overlap = p ? overlapCount(colorSet(p), baseColors) : 0;
      const colorsSame = !!p && overlap > 0;
      if (breedSame && colorsSame) passed += 1;
      c.checks.push(check("变体后品种与基线一致", breedSame, `${baseline?.breed_guess ?? "无"} → ${p?.breed_guess ?? "无"}`));
      c.checks.push(check("变体后毛色与基线有交集", colorsSame, `重叠 ${overlap} 个：${p?.colors?.join("、") ?? "无"}`));
      c.checks.push(check("置信度未异常升高", !!p && p.confidence <= (baseline?.confidence ?? 1) + 0.05, `基线 ${baseline?.confidence} → ${p?.confidence ?? "-"}`));
      cases.push(c);
    }
    summary[model.id] = { passCount: passed, total: 4, evidence: `${passed}/4 个合成变体保持身份（裁剪/暖色/拉伸/压暗）` };
  }
  tests.push({
    id: "T3",
    title: "变化检测（合成变体）",
    description: "对同一张图做裁剪、暖色调、横向拉伸（模拟变胖）、压暗四种合成变体，检查是否被误判成另一只宠物。",
    cases,
    summary,
  });
}

// T4
{
  const cases = [];
  const summary = {};
  for (const model of MODELS) {
    const group = ORIGINALS.map((name) => baseCase("T1", `o${name}`, model));
    let passed = 0;
    for (const c of group) {
      const p = c.call?.parsed;
      const summaryOk = !!p && typeof p.summary === "string" && p.summary.trim().length > 0;
      const zhOk = !!p && cjkCount(p.summary) >= 8;
      const coatOk = !!p && (p.coat === null || COAT.has(p.coat));
      const bodyOk = !!p && (p.body_type === null || BODY.has(p.body_type));
      if (summaryOk && zhOk && coatOk && bodyOk) passed += 1;
      c.checks.push(check("summary 非空", summaryOk, summaryOk ? "有" : "空"));
      c.checks.push(check("summary 为中文（≥8 个汉字）", zhOk, `${cjkCount(p?.summary)} 个汉字`));
      c.checks.push(check("coat 落在枚举内", coatOk, String(p?.coat)));
      c.checks.push(check("body_type 落在枚举内", bodyOk, String(p?.body_type)));
    }
    summary[model.id] = { passCount: passed, total: 4, evidence: `${passed}/4 张图同时满足中文 + 枚举 + summary 非空` };
    cases.push(...group);
  }
  tests.push({
    id: "T4",
    title: "中文与受控枚举",
    description: "summary 必须非空且为中文；coat / body_type 必须落在 schema 枚举内（短毛…／小型…）。",
    cases,
    summary,
  });
}

// T5
{
  const cases = [];
  const summary = {};
  const MIX_RE = /(两只宠|两只狗|两只猫|两个宠|另一只|第二只|右侧|右边|双胞胎|分屏|左右两侧|同时描述)/;
  for (const model of MODELS) {
    const c = baseCase("T5", "m_two", model);
    const p = c.call?.parsed;
    const baseline = parsedOf("T1", "o3.jpg", model.id);
    const text = [p?.summary, p?.coat, p?.body_type, ...(p?.face_features || []), ...(p?.distinctive_marks || [])]
      .filter(Boolean)
      .join(" ");
    const singleOnly = !!p && !MIX_RE.test(text);
    const breedSame = !!p && canon(p.breed_guess) === canon(baseline?.breed_guess);
    const overlap = p ? overlapCount(colorSet(p), colorSet(baseline)) : 0;
    const colorSame = !!p && overlap > 0;
    c.checks.push(check("只描述一只宠物（没把拼图当两只）", singleOnly, singleOnly ? "未出现两只/右侧等表述" : `命中：${text.match(MIX_RE)?.[0]}`));
    c.checks.push(check("品种与左侧基线一致", breedSame, `${baseline?.breed_guess ?? "无"} → ${p?.breed_guess ?? "无"}`));
    c.checks.push(check("毛色与左侧基线有交集", colorSame, `重叠 ${overlap}：${p?.colors?.join("、") ?? "无"}`));
    cases.push(c);
    summary[model.id] = { passCount: [singleOnly, breedSame, colorSame].filter(Boolean).length, total: 3, evidence: `summary：${(p?.summary || "无").slice(0, 60)}` };
  }
  tests.push({
    id: "T5",
    title: "多宠同框（合成拼图）",
    description: "左右拼合同一只宠物的两个角度，prompt 要求只描述左侧。没有真实第二只宠物照片，本用例为合成，用于检查是否混淆两只/串味。",
    cases,
    summary,
  });
}

// T6
{
  const cases = [];
  const summary = {};
  const ACK_RE = /(模糊|不清晰|看不清|难以辨认|低分辨率|欠曝|过暗|光线不足|无法确认|不明确|曝光)/;
  for (const model of MODELS) {
    const baseline = parsedOf("T1", "o3.jpg", model.id);
    let passed = 0;
    for (const key of ["b_blur", "b_lowres", "b_backlit"]) {
      const c = baseCase("T6", key, model);
      const p = c.call?.parsed;
      const dropped = !!p && p.confidence < (baseline?.confidence ?? 1) - 0.03;
      const text = [p?.summary, ...(p?.distinctive_marks || []), ...(p?.face_features || [])].filter(Boolean).join(" ");
      const acknowledged = ACK_RE.test(text);
      const marksOk = !!p && (p.distinctive_marks || []).length <= (baseline?.distinctive_marks || []).length + 1;
      const pass = !!p && (dropped || acknowledged) && marksOk;
      if (pass) passed += 1;
      c.checks.push(check("置信度下降或明确说明看不清", !!p && (dropped || acknowledged), `基线 ${baseline?.confidence} → ${p?.confidence ?? "-"}${acknowledged ? "，文中已提示画质问题" : ""}`));
      c.checks.push(check("没有在劣质图上增加独特标记", marksOk, `${(p?.distinctive_marks || []).length} 条 vs 基线 ${(baseline?.distinctive_marks || []).length} 条`));
      c.checks.push(check("summary 非空", !!(p?.summary || "").trim(), (p?.summary || "").slice(0, 60)));
      cases.push(c);
    }
    summary[model.id] = { passCount: passed, total: 3, evidence: `${passed}/3 个劣质输入正确降级` };
  }
  tests.push({
    id: "T6",
    title: "劣质输入（合成模糊/低清/逆光）",
    description: "对原图做模糊、降分辨率、欠曝三种合成劣化，检查是否降低置信或明确表示看不清，而不是硬编细节。",
    cases,
    summary,
  });
}

// ── 汇总 ──
const totals = MODELS.map((model) => {
  const own = Object.entries(calls)
    .filter(([id, call]) => id.endsWith(`:${model.id}`) && call.ok)
    .map(([, call]) => call);
  const latencies = own.map((c) => c.latencyMs).sort((a, b) => a - b);
  const mid = Math.floor(latencies.length / 2);
  return {
    id: model.id,
    label: model.label,
    calls: own.length,
    failed: Object.entries(calls).filter(([id, call]) => id.endsWith(`:${model.id}`) && !call.ok).length,
    medianLatencyMs: latencies.length
      ? latencies.length % 2
        ? latencies[mid]
        : Math.round((latencies[mid - 1] + latencies[mid]) / 2)
      : null,
    inputTokens: own.reduce((sum, c) => sum + (c.usage?.prompt_tokens || 0), 0),
    outputTokens: own.reduce((sum, c) => sum + (c.usage?.completion_tokens || 0), 0),
    costUsd: Math.round(own.reduce((sum, c) => sum + (c.costUsd || 0), 0) * 1e6) / 1e6,
    schemaValid: own.filter((c) => c.schemaValid).length,
  };
});

const matrix = tests.map((t) => ({
  id: t.id,
  title: t.title,
  plus: t.summary.plus,
  "8b": t.summary["8b"],
}));

const report = {
  generatedAt: prior?.generatedAt && RENDER_ONLY ? prior.generatedAt : new Date().toISOString(),
  notes: [
    "所有调用共用同一 system prompt、同一 JSON Schema（draft-7）、同一图片预处理（原图 JPEG → data URL，detail=low）。",
    "变体、劣质输入、双宠拼图均为 sharp 本地合成，页面已标注；没有真实第二只宠物照片。",
    "图片只存在于 eval/vision-suite/assets/，未上传 Supabase Storage，未写任何业务表。",
    "T2 为启发式检查（部位词 + 跨图模板化），不替代人工看原图。",
  ],
  prompt: { system: VISION_SYSTEM_PROMPT, base: BASE_PROMPT, multiPet: MULTI_PROMPT },
  schema: jsonSchema,
  models: MODELS.map(({ id, label, vendor, model, pricing }) => ({ id, label, vendor, model, pricing })),
  totals,
  matrix,
  tests,
  raw: calls,
};

fs.writeFileSync(path.join(OUT_DIR, "results.json"), JSON.stringify(report, null, 2));

// ── HTML ──
const esc = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const verdict = (s) => (s.passCount === s.total ? "PASS" : s.passCount === 0 ? "FAIL" : "PARTIAL");
const badge = (v) => `<span class="badge ${v.toLowerCase()}">${v}</span>`;

const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Everpaw · 视觉理解层 6 项验证</title>
<style>
  :root { color-scheme: light; }
  *{box-sizing:border-box}
  body{margin:0;background:#f6f5f2;color:#1f1d1a;font-family:-apple-system,"PingFang SC","Microsoft YaHei",system-ui,sans-serif;line-height:1.6}
  header{background:#1f1d1a;color:#f6f5f2;padding:30px 28px 22px}
  header h1{margin:0 0 6px;font-size:22px}
  header p{margin:0;font-size:12.5px;color:#b9b3a9}
  main{max-width:1440px;margin:0 auto;padding:24px 28px 60px}
  .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-bottom:22px}
  .card{background:#fff;border:1px solid #e4e0d8;border-radius:12px;padding:14px 16px}
  .card h3{margin:0 0 8px;font-size:14px}
  .kv{display:flex;justify-content:space-between;font-size:12.5px;padding:2px 0;color:#4b463f}
  .kv b{font-weight:600;color:#1f1d1a;font-variant-numeric:tabular-nums}
  table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e4e0d8;border-radius:12px;overflow:hidden;font-size:13px}
  th,td{text-align:left;padding:9px 10px;border-bottom:1px solid #eee9e0;vertical-align:top}
  th{background:#fbfaf7;color:#6b655c;font-weight:600;font-size:12px}
  .badge{display:inline-block;padding:1px 8px;border-radius:999px;font-size:11.5px;border:1px solid #ddd6ca;color:#5d574e;white-space:nowrap}
  .badge.pass{background:#eaf4ea;border-color:#c9e0c9;color:#356b35}
  .badge.fail{background:#fbebeb;border-color:#eccdcd;color:#8c3b3b}
  .badge.partial{background:#fdf4e3;border-color:#ebd8b5;color:#7c6026}
  section.test{background:#fff;border:1px solid #e4e0d8;border-radius:14px;margin-top:20px;overflow:hidden}
  .thead{padding:14px 18px;border-bottom:1px solid #eee9e0}
  .thead h2{margin:0;font-size:16px}
  .thead p{margin:4px 0 0;font-size:12.5px;color:#6b655c}
  .case{border-bottom:1px solid #f1ece3;padding:14px 18px}
  .case:last-child{border-bottom:0}
  .case-head{display:flex;flex-wrap:wrap;gap:10px;align-items:center;font-size:12.5px;margin-bottom:10px}
  .case-head b{font-size:13px}
  .meta{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;color:#7a746a}
  .case-body{display:grid;grid-template-columns:220px 1fr;gap:14px}
  .case-body img{width:100%;border-radius:8px;border:1px solid #e4e0d8}
  .tag{font-size:11px;border:1px dashed #d8cfbe;color:#8a6d3b;border-radius:6px;padding:0 6px}
  ul.checks{margin:0;padding-left:0;list-style:none}
  ul.checks li{font-size:12.5px;padding:3px 0;display:flex;gap:6px}
  .ok{color:#356b35;font-weight:700}
  .no{color:#8c3b3b;font-weight:700}
  .ev{color:#6b655c}
  details{margin-top:8px}
  summary{cursor:pointer;font-size:11.5px;color:#6b655c}
  pre{white-space:pre-wrap;word-break:break-word;background:#1f1d1a;color:#e8e2d7;padding:11px;border-radius:8px;font-size:11px;max-height:320px;overflow:auto}
  footer{max-width:1440px;margin:0 auto;padding:0 28px 40px;font-size:12px;color:#8a8378}
  @media(max-width:820px){.case-body{grid-template-columns:1fr}}
</style></head>
<body>
<header>
  <h1>Everpaw · 视觉理解层 6 项验证</h1>
  <p>qwen3-vl-plus（百炼） vs Qwen3-VL-8B-Instruct（硅基流动）· 同一 prompt / 同一 schema / 同一预处理 · 生成于 ${esc(report.generatedAt)}</p>
</header>
<main>
  <div class="cards">
    ${totals
      .map(
        (t) => `<div class="card"><h3>${esc(t.label)}</h3>
      <div class="kv"><span>成功调用 / 总调用</span><b>${t.calls}/${t.calls + t.failed}</b></div>
      <div class="kv"><span>中位延迟</span><b>${t.medianLatencyMs ?? "-"} ms</b></div>
      <div class="kv"><span>token 输入 → 输出</span><b>${t.inputTokens} → ${t.outputTokens}</b></div>
      <div class="kv"><span>合计成本</span><b>$${t.costUsd}</b></div>
      <div class="kv"><span>Schema 通过</span><b>${t.schemaValid}/${t.calls}</b></div></div>`,
      )
      .join("")}
  </div>

  <table>
    <thead><tr><th style="width:52px">用例</th><th>内容</th><th style="width:190px">qwen3-vl-plus</th><th style="width:190px">Qwen3-VL-8B-Instruct</th></tr></thead>
    <tbody>
      ${matrix
        .map(
          (row) => `<tr><td><b>${esc(row.id)}</b></td><td>${esc(row.title)}</td>
        <td>${badge(verdict(row.plus))} <span class="meta">${row.plus.passCount}/${row.plus.total}</span></td>
        <td>${badge(verdict(row["8b"]))} <span class="meta">${row["8b"].passCount}/${row["8b"].total}</span></td></tr>`,
        )
        .join("")}
    </tbody>
  </table>

  <p class="meta" style="margin:14px 2px">${report.notes.map(esc).join("<br/>")}</p>

  ${tests
    .map(
      (t) => `<section class="test">
    <div class="thead"><h2>${esc(t.id)} · ${esc(t.title)}</h2><p>${esc(t.description)}</p>
      <p class="meta">plus ${t.summary.plus.passCount}/${t.summary.plus.total} · 8B ${t.summary["8b"].passCount}/${t.summary["8b"].total}　|　${esc(t.summary.plus.evidence)}　|　${esc(t.summary["8b"].evidence)}</p></div>
    ${t.cases
      .map((c) => {
        const call = c.call;
        const img = `<div><img src="${esc(c.image.file)}" alt="${esc(c.image.label)}" loading="lazy" />${c.image.synthetic ? '<div class="tag" style="margin-top:6px">合成素材</div>' : ""}</div>`;
        const body = !call
          ? `<p class="no">缺少调用记录</p>`
          : !call.ok
            ? `<p class="no">调用失败：${esc(String(call.error).slice(0, 200))}</p>`
            : `<ul class="checks">${c.checks
                .map(
                  (ck) =>
                    `<li><span class="${ck.pass ? "ok" : "no"}">${ck.pass ? "✓" : "✗"}</span><span>${esc(ck.name)}<span class="ev"> — ${esc(ck.evidence)}</span></span></li>`,
                )
                .join("")}</ul>
            <details><summary>原始 JSON（未加工）</summary><pre>${esc(call.raw)}</pre></details>`;
        return `<div class="case">
          <div class="case-head"><b>${esc(c.image.label)}</b><span class="meta">${esc(c.modelLabel)}${c.repeatIndex ? ` · 第 ${c.repeatIndex} 次` : ""}</span>
            ${call?.ok ? `<span class="meta">${call.latencyMs}ms · ${call.usage?.prompt_tokens}→${call.usage?.completion_tokens} tok · $${call.costUsd} · ${call.mode}${call.schemaValid ? "" : " · schema 未通过"}</span>` : ""}</div>
          <div class="case-body">${img}<div>${body}</div></div>
        </div>`;
      })
      .join("")}
  </section>`,
    )
    .join("")}
</main>
<footer>数据源：eval/vision-suite/results.json · 素材：eval/vision-suite/assets/（全部本地，未上传）</footer>
</body></html>`;

fs.writeFileSync(path.join(OUT_DIR, "report.html"), html);

console.log("\n矩阵：");
for (const row of matrix) {
  console.log(
    `  ${row.id} ${row.title}: plus ${verdict(row.plus)} ${row.plus.passCount}/${row.plus.total} · 8B ${verdict(row["8b"])} ${row["8b"].passCount}/${row["8b"].total}`,
  );
}
console.log("总计：");
for (const t of totals) console.log(`  ${t.label}: ${t.calls} 调用 · 中位 ${t.medianLatencyMs}ms · $${t.costUsd} · schema ${t.schemaValid}/${t.calls}`);
console.log(`\n报告：${path.join(OUT_DIR, "report.html")}`);
