<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## 发布：仅 Vercel 英文站

Everpaw 当前只发布面向海外用户的英文站，不再发布国内站点（2026-12-16 产品决策）。Trae 上的 `everpaw` 与 `everpaw-api` 两个站点已冻结，不再接收新部署；国内版本未来作为独立产品重新立项，不复用当前生产基础设施。

| 目标 | 内容 | 地址 |
| --- | --- | --- |
| Vercel `lifemori-api` | 独立 API（`apps/api`） | https://lifemori-api.vercel.app |
| Vercel `lifemori` | 前端体验层（`apps/web`），English only | https://lifemori.vercel.app |

> 2026-12-17：旧 everpaw 对外域名（`everpaw-web.vercel.app`、`everpaw-api.vercel.app`、`everpaw-eosin.vercel.app` 及自动生成的 `<project>-<team>.vercel.app`）已全部移除。Vercel 项目名已从 `everpaw-web` / `everpaw-api` 改为 `lifemori` / `lifemori-api`（项目 ID 不变），因此 `<project>.vercel.app` 默认生产域名本身就是 lifemori 域名，CLI 部署不会再重建 everpaw 域名。npm workspace 包名仍为 `everpaw-web` / `everpaw-api`，与 Vercel 项目名无关。

### 发布顺序

1. 先跑 `npm run typecheck` 与 `npm run build`，确认本地无回归。
2. 发布 API：`npx --no-install vercel deploy --prod -p lifemori-api -y`。
3. 发布前端：`npx --no-install vercel deploy --prod -p lifemori -y`。
4. 线上验收通过后再汇报结果。

### 生产环境变量

- Vercel `lifemori-api`：Supabase（`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`、`SUPABASE_MEDIA_BUCKET`）、`AI_*`（provider、base URL、key、understanding / vision 模型、timeout）、`EVERPAW_ALLOWED_ORIGINS=https://lifemori.vercel.app,http://localhost:3000`。
- Vercel `lifemori`：`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`NEXT_PUBLIC_API_BASE_URL=https://lifemori-api.vercel.app`（`NEXT_PUBLIC_*` 构建期内联，构建时就要给）。

### 语言与本地化

- 产品语言只有 English（`en-US`）：界面、错误提示、AI 输出、SEO 文案不得出现中文残留；日期与数字按 `en-US` 格式化，体重存储统一 kg、展示支持 kg/lb。
- 用户原始输入与已入库内容保持原语言，不做运行时翻译。
- 前端已完成英文化与 Global UX 重构（2026-12-16），后续新增界面与提示文案必须保持 English，差距记录见 `docs/global-ux-audit.md`。

### 验收

本地：先起 `npm run dev:api`（3001）与 `npm run dev:web`（3000），再执行：

```bash
EVERPAW_BASE_URL=http://localhost:3000 EVERPAW_API_BASE_URL=http://localhost:3001 npm run verify:m3
```

线上：

```bash
EVERPAW_BASE_URL=https://lifemori.vercel.app EVERPAW_API_BASE_URL=https://lifemori-api.vercel.app npm run verify:m1
EVERPAW_BASE_URL=https://lifemori.vercel.app EVERPAW_API_BASE_URL=https://lifemori-api.vercel.app npm run verify:m2
EVERPAW_BASE_URL=https://lifemori.vercel.app EVERPAW_API_BASE_URL=https://lifemori-api.vercel.app npm run verify:m3
```