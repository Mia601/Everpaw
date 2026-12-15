#!/usr/bin/env node
/**
 * Everpaw 环境准备（幂等）
 * - 检查数据库迁移是否已执行
 * - 创建私有媒体 Bucket
 * - 创建一个用于验收的测试账号（邮箱已确认）
 *
 * 用法：npm run setup:supabase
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

const URL_BASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BUCKET = process.env.SUPABASE_MEDIA_BUCKET || "pet-media";
const TEST_EMAIL = process.env.EVERPAW_TEST_EMAIL || "everpaw.verify@example.com";
const TEST_PASSWORD = process.env.EVERPAW_TEST_PASSWORD || "everpaw-verify-2026";

if (!URL_BASE || !SERVICE) {
  console.error("✗ 缺少 NEXT_PUBLIC_SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const headers = {
  apikey: SERVICE,
  Authorization: `Bearer ${SERVICE}`,
  "Content-Type": "application/json",
};

async function main() {
  console.log(`Everpaw setup → ${URL_BASE}`);

  // 1. schema 检查
  const schemaRes = await fetch(`${URL_BASE}/rest/v1/pets?select=id&limit=1`, { headers });
  const schemaText = await schemaRes.text();
  if (!schemaRes.ok) {
    console.error("✗ 数据表尚未创建。请先执行数据库迁移：");
    console.error('  psql "$SUPABASE_DB_URL" -f supabase/migrations/20261214090000_everpaw_m1.sql');
    console.error(`  详情：${schemaText.slice(0, 200)}`);
    process.exit(1);
  }
  console.log("✓ 数据表已就绪");

  // 2. Bucket：私有，照片 + 视频（与 migrations 中的配置保持一致）
  const bucketConfig = {
    public: false,
    file_size_limit: 52428800,
    allowed_mime_types: [
      "image/jpeg",
      "image/png",
      "image/webp",
      "video/mp4",
      "video/quicktime",
      "video/webm",
    ],
  };
  const bucketRes = await fetch(`${URL_BASE}/storage/v1/bucket/${BUCKET}`, { headers });
  if (bucketRes.status === 404) {
    const createRes = await fetch(`${URL_BASE}/storage/v1/bucket`, {
      method: "POST",
      headers,
      body: JSON.stringify({ id: BUCKET, name: BUCKET, ...bucketConfig }),
    });
    if (!createRes.ok) {
      console.error(`✗ 创建 Bucket 失败：${(await createRes.text()).slice(0, 200)}`);
      process.exit(1);
    }
    console.log(`✓ 已创建私有 Bucket：${BUCKET}`);
  } else {
    const updateRes = await fetch(`${URL_BASE}/storage/v1/bucket/${BUCKET}`, {
      method: "PUT",
      headers,
      body: JSON.stringify(bucketConfig),
    });
    if (!updateRes.ok) {
      console.error(`✗ 更新 Bucket 配置失败：${(await updateRes.text()).slice(0, 200)}`);
      process.exit(1);
    }
    console.log(`✓ Bucket 已就绪：${BUCKET}（照片 + 视频）`);
  }

  // 3. 测试账号
  const loginRes = await fetch(`${URL_BASE}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: SERVICE, "Content-Type": "application/json" },
    body: JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD }),
  });

  if (loginRes.ok) {
    console.log(`✓ 测试账号可用：${TEST_EMAIL}`);
  } else {
    const createRes = await fetch(`${URL_BASE}/auth/v1/admin/users`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        email: TEST_EMAIL,
        password: TEST_PASSWORD,
        email_confirm: true,
      }),
    });
    if (!createRes.ok) {
      console.error(`✗ 创建测试账号失败：${(await createRes.text()).slice(0, 300)}`);
      process.exit(1);
    }
    console.log(`✓ 已创建测试账号：${TEST_EMAIL}`);
  }

  console.log("全部就绪。可以运行：npm run verify:m1 -- <宠物照片路径>");
}

main().catch((error) => {
  console.error("✗", error);
  process.exit(1);
});
