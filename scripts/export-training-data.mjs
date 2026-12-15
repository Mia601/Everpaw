#!/usr/bin/env node
/**
 * 导出训练数据集（仅已授权 + 已审核 + 已脱敏的样本）。
 *
 * 用法：
 *   npm run export:training              # 导出到 cache/training-dataset-<date>.jsonl
 *   npm run export:training -- --out ./data.jsonl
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

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;

const outIndex = process.argv.indexOf("--out");
const outFile =
  outIndex >= 0 && process.argv[outIndex + 1]
    ? path.resolve(process.argv[outIndex + 1])
    : path.join(ROOT, "cache", `training-dataset-${new Date().toISOString().slice(0, 10)}.jsonl`);

async function main() {
  if (!SUPABASE_URL || !SERVICE) {
    console.error("缺少 NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
    process.exit(2);
  }

  const response = await fetch(
    `${SUPABASE_URL}/rest/v1/training_dataset_v1?select=*&order=created_at.asc`,
    {
      headers: {
        apikey: SERVICE,
        Authorization: `Bearer ${SERVICE}`,
        Accept: "application/json",
      },
    },
  );

  if (!response.ok) {
    const text = await response.text();
    console.error(`导出失败 HTTP ${response.status}：${text.slice(0, 300)}`);
    console.error("请确认已执行迁移 20261214120000_everpaw_ai_governance.sql");
    process.exit(1);
  }

  const rows = await response.json();
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, rows.map((row) => JSON.stringify(row)).join("\n"), "utf8");

  const withVision = rows.filter((row) => row.vision_output != null).length;
  const uploaded = rows.filter((row) => (row.image_paths ?? []).length > 0).length;
  console.log(`已导出 ${rows.length} 条样本 → ${path.relative(ROOT, outFile)}`);
  console.log(`含视觉结果：${withVision} 条 · 关联图片：${uploaded} 条`);
}

main().catch((error) => {
  console.error("导出中断：", error.message);
  process.exit(1);
});
