#!/usr/bin/env node
/**
 * Lifemori SEO 验收脚本（真实 HTTP + 真实公开数据，不灌 fixture）
 *
 *  A. sitemap.xml：结构、规范域名、私有路径隔离、公开生命覆盖、lastmod
 *  B. robots.txt：sitemap 声明、允许抓取、登录后路由排除、认证页不被误禁
 *  C. metadata：canonical、OG/Twitter PNG 图、私有页 noindex、OG 图真实可读
 *
 * 用法：npm run verify:seo
 *  本地：EVERPAW_BASE_URL=http://localhost:3000 EVERPAW_API_BASE_URL=http://localhost:3001
 *  线上：EVERPAW_BASE_URL=https://lifemori.vercel.app EVERPAW_API_BASE_URL=https://lifemori-api.vercel.app
 *
 *  CANONICAL 为 metadata 的规范域名，默认等于被测站点 SITE（本地 dev 与线上各自
 *  通过 NEXT_PUBLIC_SITE_URL 配成自身 origin）；自定义域名场景可用
 *  EVERPAW_CANONICAL_URL 显式覆盖。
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
const CANONICAL = (process.env.EVERPAW_CANONICAL_URL || SITE).replace(/\/+$/, "");

const results = [];
function record(name, status, detail = "") {
  results.push({ name, status, detail });
  console.log(`${status === "pass" ? "✓" : status === "skip" ? "○" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
}
const assert = (name, condition, detail) => record(name, condition ? "pass" : "fail", detail);

async function get(pathname, options) {
  return fetch(`${SITE}${pathname}`, options);
}

const PRIVATE_PATTERNS = [
  "/settings",
  "/my-lives",
  "/create",
  "/auth/",
  "/studio",
  "/portrait",
  "/memories",
];

async function main() {
  // ── A. sitemap.xml ────────────────────────────────────────────
  const sitemapRes = await get("/sitemap.xml");
  const sitemapType = sitemapRes.headers.get("content-type") || "";
  const sitemapBody = await sitemapRes.text();
  assert("A sitemap.xml 返回 200 且为 XML", sitemapRes.status === 200 && sitemapType.includes("xml"),
    `status=${sitemapRes.status} type=${sitemapType}`);

  assert("A 输出标准 urlset", sitemapBody.includes("<urlset") &&
    sitemapBody.includes("http://www.sitemaps.org/schemas/sitemap/0.9"),
    `bytes=${sitemapBody.length}`);

  const locs = [...sitemapBody.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  assert("A 含首页与 /discover", locs.some((l) => l === CANONICAL || l === `${CANONICAL}/`) &&
    locs.includes(`${CANONICAL}/discover`), `locs=${locs.length}`);

  const badHosts = locs.filter(
    (l) => !l.startsWith(`${CANONICAL}/`) && l !== CANONICAL,
  );
  assert("A 全部 URL 使用规范域名绝对地址", badHosts.length === 0,
    badHosts.length ? `异常=${badHosts.slice(0, 3).join(",")}` : `count=${locs.length}`);

  const leaked = locs.filter((l) => PRIVATE_PATTERNS.some((p) => l.includes(p)) || l.includes("?"));
  assert("A 不含私有/认证/旧路径与查询串", leaked.length === 0,
    leaked.length ? `泄漏=${leaked.slice(0, 3).join(",")}` : "无泄漏");

  // 动态部分：与真实 discover 页公开列表比对
  let discoveredIds = null;
  try {
    const discoverRes = await fetch(`${API}/api/discover`);
    const discoverJson = await discoverRes.json().catch(() => null);
    if (discoverRes.ok && discoverJson?.ok && Array.isArray(discoverJson.lives)) {
      discoveredIds = discoverJson.lives.map((l) => l.id);
    }
  } catch (error) {
    // 由下方 skip 分支处理
  }
  if (discoveredIds === null) {
    record("A 公开生命进入 sitemap", "skip", "discover API 不可用");
  } else if (discoveredIds.length === 0) {
    record("A 公开生命进入 sitemap", "skip", "当前无公开生命");
  } else {
    const missing = discoveredIds.filter((id) => !locs.includes(`${CANONICAL}/life/${id}`));
    assert("A 公开生命进入 sitemap", missing.length === 0,
      `public=${discoveredIds.length} missing=${missing.length}`);
  }

  const lastmods = [...sitemapBody.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1]);
  assert("A lastmod 为有效时间", lastmods.length > 0 && lastmods.every((v) => !Number.isNaN(Date.parse(v))),
    `count=${lastmods.length}`);

  // ── B. robots.txt ─────────────────────────────────────────────
  const robotsRes = await get("/robots.txt");
  const robotsBody = await robotsRes.text();
  assert("B robots.txt 返回 200", robotsRes.status === 200 && /^User-Agent:/im.test(robotsBody),
    `status=${robotsRes.status}`);

  assert("B 声明 sitemap", robotsBody.includes(`Sitemap: ${CANONICAL}/sitemap.xml`),
    CANONICAL);

  const disallowAll = /^Disallow:\s*\/\s*$/m.test(robotsBody);
  assert("B 允许全站抓取", /^User-Agent:\s*\*/im.test(robotsBody) && /^Allow:\s*\//im.test(robotsBody) && !disallowAll);

  const requiredDisallows = ["/create", "/my-lives", "/settings", "/auth/", "/life/*/studio", "/life/*/portrait"];
  const missingDisallows = requiredDisallows.filter((d) => !robotsBody.includes(`Disallow: ${d}`));
  assert("B 排除登录后路由", missingDisallows.length === 0,
    missingDisallows.length ? `缺少=${missingDisallows.join(",")}` : "6/6");

  // 认证页靠 noindex 而不是 disallow，否则爬虫读不到 noindex
  const wronglyBlocked = ["/login", "/signup", "/forgot-password"].filter((p) =>
    robotsBody.includes(`Disallow: ${p}`),
  );
  assert("B 认证页不被 robots.txt 误禁", wronglyBlocked.length === 0,
    wronglyBlocked.length ? wronglyBlocked.join(",") : "靠 noindex 生效");

  // ── C. metadata 与 OG 图 ──────────────────────────────────────
  const homeHtml = await (await get("/")).text();
  assert("C 首页 canonical 指向规范域名",
    /rel="canonical"/.test(homeHtml) && homeHtml.includes(CANONICAL),
    CANONICAL);

  const ogImageOk = homeHtml.includes("og-image.png") && !homeHtml.includes("og-image.svg") &&
    /property="og:image"/.test(homeHtml);
  assert("C 首页 og:image 为 PNG 而非 SVG", ogImageOk);

  assert("C 首页 OG/Twitter 基础字段",
    homeHtml.includes('content="en_US"') &&
    homeHtml.includes('property="og:site_name"') &&
    homeHtml.includes('content="summary_large_image"'));

  const discoverHtml = await (await get("/discover")).text();
  assert("C /discover canonical 与 description",
    discoverHtml.includes(`${CANONICAL}/discover`) &&
    discoverHtml.includes("Public life stories shared by their owners"));

  for (const page of ["/login", "/signup", "/forgot-password", "/auth/verified"]) {
    const html = await (await get(page)).text();
    const noindex = /name="robots"[^>]*content="[^"]*noindex/.test(html) ||
      /content="[^"]*noindex[^"]*"[^>]*name="robots"/.test(html);
    assert(`C ${page} 输出 noindex`, noindex);
  }

  const pngRes = await get("/brand/og-image.png");
  const pngBuffer = Buffer.from(await pngRes.arrayBuffer());
  const isPng = pngBuffer.length > 24 && pngBuffer.subarray(0, 8).equals(
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  );
  const width = isPng ? pngBuffer.readUInt32BE(16) : 0;
  const height = isPng ? pngBuffer.readUInt32BE(20) : 0;
  assert("C OG PNG 可读且为 1200x630", pngRes.status === 200 && isPng && width === 1200 && height === 630,
    `status=${pngRes.status} size=${width}x${height} bytes=${pngBuffer.length}`);
}

main()
  .catch((error) => {
    record("脚本执行", "fail", error instanceof Error ? error.message : String(error));
  })
  .finally(() => {
    const passed = results.filter((r) => r.status === "pass").length;
    const failed = results.filter((r) => r.status === "fail").length;
    const skipped = results.filter((r) => r.status === "skip").length;
    console.log(`\n结果：${passed} 通过 · ${failed} 失败 · ${skipped} 跳过`);
    if (failed > 0) process.exitCode = 1;
  });
