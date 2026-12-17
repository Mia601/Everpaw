#!/usr/bin/env node
/**
 * Lifemori 安全与审计验收脚本（真实 HTTP，不灌 fixture）
 *
 *  A. 前端安全响应头与 CSP：关键指令、允许的 API/Supabase 源、静态资源不被误伤
 *  B. API 安全头与 CORS 未被破坏
 *  C. 请求级审计：x-request-id 生成、不可伪造、覆盖预检与错误响应
 *  D. 页内 Suspense 骨架：公开页与认证页使用统一骨架原语
 *
 * 用法：npm run verify:security
 *  本地：EVERPAW_BASE_URL=http://localhost:3000 EVERPAW_API_BASE_URL=http://localhost:3001
 *  线上：EVERPAW_BASE_URL=https://lifemori.vercel.app EVERPAW_API_BASE_URL=https://lifemori-api.vercel.app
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

const SITE = (process.env.EVERPAW_BASE_URL || "http://localhost:3000").replace(/\/+$/, "");
const API = (process.env.EVERPAW_API_BASE_URL || "http://localhost:3001").replace(/\/+$/, "");
const SUPABASE = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
const IS_PROD = !SITE.includes("localhost") && !SITE.includes("127.0.0.1");

const results = [];
function record(name, status, detail = "") {
  results.push({ name, status, detail });
  console.log(`${status === "pass" ? "✓" : status === "skip" ? "○" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
}
const assert = (name, condition, detail) => record(name, condition ? "pass" : "fail", detail);

function cspDirective(csp, name) {
  const match = csp.match(new RegExp(`(?:^|;\\s*)${name}\\s+([^;]+)`));
  return match ? match[1].trim() : "";
}

async function main() {
  // ── A. 前端安全头 / CSP ─────────────────────────────────────
  const home = await fetch(`${SITE}/`);
  const csp = home.headers.get("content-security-policy") || "";
  assert("A 首页返回 200 且带 CSP", home.status === 200 && csp.length > 0,
    `status=${home.status} csp=${csp.length} chars`);

  const requiredDirectives = {
    "default-src": "'self'",
    "object-src": "'none'",
    "base-uri": "'self'",
    "form-action": "'self'",
    "frame-ancestors": "'none'",
  };
  for (const [name, value] of Object.entries(requiredDirectives)) {
    assert(`A CSP ${name} = ${value}`, cspDirective(csp, name) === value, cspDirective(csp, name));
  }

  const connect = cspDirective(csp, "connect-src");
  const expectedApi = new URL(
    process.env.NEXT_PUBLIC_API_BASE_URL || (IS_PROD ? "https://lifemori-api.vercel.app" : API),
  ).origin;
  assert("A CSP connect-src 放行独立 API", connect.split(/\s+/).includes(expectedApi), expectedApi);
  if (SUPABASE) {
    assert("A CSP connect-src 放行 Supabase", connect.split(/\s+/).includes(new URL(SUPABASE).origin),
      new URL(SUPABASE).origin);
    assert("A CSP img-src 放行 Supabase 素材",
      cspDirective(csp, "img-src").split(/\s+/).includes(new URL(SUPABASE).origin));
  } else {
    record("A CSP connect-src 放行 Supabase", "skip", "缺少 NEXT_PUBLIC_SUPABASE_URL");
    record("A CSP img-src 放行 Supabase 素材", "skip", "缺少 NEXT_PUBLIC_SUPABASE_URL");
  }

  const scripts = cspDirective(csp, "script-src");
  if (IS_PROD) {
    assert("A 生产 CSP 不含 unsafe-eval", !scripts.includes("unsafe-eval"));
    assert("A 生产启用 upgrade-insecure-requests", csp.includes("upgrade-insecure-requests"));
  } else {
    record("A 生产 CSP 不含 unsafe-eval", "skip", "本地 dev 需要 unsafe-eval");
    record("A 生产启用 upgrade-insecure-requests", "skip", "仅生产环境");
  }
  assert("A script-src 未放行第三方域", !/(https?:\/\/)/.test(scripts.replace(/'[^']*'/g, "")),
    scripts);

  const expectedHeaders = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-frame-options": "DENY",
  };
  for (const [key, value] of Object.entries(expectedHeaders)) {
    assert(`A ${key} = ${value}`, home.headers.get(key) === value, home.headers.get(key) || "(缺失)");
  }
  assert("A Permissions-Policy 禁用敏感能力",
    (home.headers.get("permissions-policy") || "").includes("camera=()"));

  if (IS_PROD) {
    assert("A 生产启用 HSTS", (home.headers.get("strict-transport-security") || "").includes("max-age="),
      home.headers.get("strict-transport-security") || "(缺失)");
  } else {
    record("A 生产启用 HSTS", "skip", "仅生产环境");
  }

  for (const route of ["/sitemap.xml", "/robots.txt", "/brand/og-image.png"]) {
    const res = await fetch(`${SITE}${route}`);
    assert(`A ${route} 与安全头共存`, res.status === 200 && res.headers.get("x-content-type-options") === "nosniff",
      `status=${res.status}`);
  }

  // HTML 中实际引用的资源必须落在 CSP 允许源内
  const html = await home.text();
  const sources = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="(https?:\/\/[^"]+)"/g)].map((m) => {
    try { return new URL(m[1]).origin; } catch { return ""; }
  }).filter(Boolean);
  const allowed = new Set([new URL(SITE).origin, expectedApi, ...(SUPABASE ? [new URL(SUPABASE).origin] : [])]);
  const blocked = [...new Set(sources)].filter((o) => !allowed.has(o));
  assert("A HTML 外部资源均在 CSP 允许源内", blocked.length === 0,
    blocked.length ? `越界=${blocked.join(",")}` : `sources=${[...new Set(sources)].length}`);

  // ── B. API 安全头 / CORS ─────────────────────────────────────
  const apiRes = await fetch(`${API}/api/ai/status`);
  assert("B API 返回 200", apiRes.status === 200, `status=${apiRes.status}`);
  assert("B API nosniff", apiRes.headers.get("x-content-type-options") === "nosniff");
  assert("B API 拒绝被嵌套", apiRes.headers.get("x-frame-options") === "DENY");

  const expectedOrigin = IS_PROD ? "https://lifemori.vercel.app" : "http://localhost:3000";
  const cors = await fetch(`${API}/api/ai/status`, { headers: { Origin: expectedOrigin } });
  assert("B CORS 仍放行站点 origin",
    cors.headers.get("access-control-allow-origin") === expectedOrigin,
    cors.headers.get("access-control-allow-origin") || "(未放行)");

  // ── C. 请求级审计 ───────────────────────────────────────────
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const first = await fetch(`${API}/api/ai/status`);
  const rid1 = first.headers.get("x-request-id") || "";
  assert("C 响应带 x-request-id", UUID.test(rid1), rid1 || "(缺失)");

  const second = await fetch(`${API}/api/ai/status`);
  const rid2 = second.headers.get("x-request-id") || "";
  assert("C 每次请求生成唯一 id", UUID.test(rid2) && rid2 !== rid1, `${rid1} / ${rid2}`);

  const forged = await fetch(`${API}/api/ai/status`, { headers: { "x-request-id": "forged-client-value" } });
  const ridForged = forged.headers.get("x-request-id") || "";
  assert("C 客户端伪造 id 不被采信", UUID.test(ridForged) && ridForged !== "forged-client-value", ridForged);

  const preflight = await fetch(`${API}/api/ai/status`, {
    method: "OPTIONS",
    headers: { Origin: "https://lifemori.vercel.app" },
  });
  assert("C OPTIONS 预检带 x-request-id", preflight.status === 204 && UUID.test(preflight.headers.get("x-request-id") || ""),
    `status=${preflight.status}`);

  const missing = await fetch(`${API}/api/does-not-exist`);
  assert("C 错误响应带 x-request-id", UUID.test(missing.headers.get("x-request-id") || ""),
    `status=${missing.status}`);

  assert("C 响应头不泄露凭据", !first.headers.has("authorization") && !first.headers.has("x-api-key"));

  // ── D. 页内 Suspense 骨架 ────────────────────────────────────
  const discoverHtml = await (await fetch(`${SITE}/discover`)).text();
  assert("D discover 页含流式骨架 fallback",
    discoverHtml.includes('role="status"') && discoverHtml.includes("animate-breathe") &&
    discoverHtml.includes("Loading public stories"),
    `bytes=${discoverHtml.length}`);
  assert("D discover 页头先于结果到达",
    discoverHtml.indexOf("Lives being told") < discoverHtml.indexOf("Loading public stories"));

  for (const page of ["/login", "/signup", "/auth/verified"]) {
    const html = await (await fetch(`${SITE}${page}`)).text();
    // Auth pages render their route-level PageLoading (form variant) during SSR;
    // the InlineSkeleton fallback covers the client-side Suspense boundary.
    const hasSkeleton = html.includes("animate-breathe");
    assert(`D ${page} 使用骨架占位`, hasSkeleton);
    assert(`D ${page} 不再使用纯文字 fallback`, !html.includes(">Opening…</div>"));
  }
}

main()
  .catch((error) => record("脚本执行", "fail", error instanceof Error ? error.message : String(error)))
  .finally(() => {
    const passed = results.filter((r) => r.status === "pass").length;
    const failed = results.filter((r) => r.status === "fail").length;
    const skipped = results.filter((r) => r.status === "skip").length;
    console.log(`\n结果：${passed} 通过 · ${failed} 失败 · ${skipped} 跳过`);
    if (failed > 0) process.exitCode = 1;
  });
