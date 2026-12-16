# Everpaw M4 开发交接文档

> 交接时间：2026-12-16。交接范围：M4 Living Life Experience（Phase 0 审计完成、Phase 1 完成并验收，Phase 2–4 未开始）。
> 本文档只写仓库里**已存在**的事实与已验证的结论。凡未在代码中出现的表、接口、功能，都不要假设它存在。

---

## 1. 项目与当前版本

- 产品：Everpaw，AI 驱动的宠物生命记忆与成长平台。Slogan：Every Paw Has a Story.
- 仓库：`/Users/mia/Coding/Everpaw`，分支 `main`，npm workspaces：`apps/web`、`apps/api`、`packages/shared`。
- 线上：前端 `https://everpaw-web.vercel.app`，API `https://everpaw-api.vercel.app`。仅发布英文站。
- 当前代码状态：**工作区有 73 个未提交变更**，包含 M3 收尾、Global UX 英文化重构、Phase 1 全部改动，均未提交。接手后先不要盲目 `git add -A`，按功能分组提交或先与产品确认提交策略。

### 1.1 版本进度

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| M1 | 完成并验收 | 自然语言建档、AI 结构化提取、确认写入、视觉理解、可见性、删除 |
| M2 | 完成并验收 | Life Studio 日常更新、事务写入、时间线、记忆查询、生命版本 |
| M3 | 完成并验收 | 视频媒体、封面、公开主页分享、发现页 |
| M4 Phase 0 | 完成 | 审计报告 `docs/m4-phase0-audit.md`（架构 / ER / 映射 / 风险 / 拆解 / 决策） |
| M4 Phase 1 | 完成并验收 | Life Home 重构、Studio 逐条确认与恢复、单条记忆编辑、`verify:m4a` |
| M4 Phase 2 | 未开始 | Life Timeline 筛选/搜索 + Life Evolution |
| M4 Phase 3 | 未开始 | Living Portrait（供应商已确认，无代码） |
| M4 Phase 4 | 未开始 | 集成验收；Life Movie 留后续版本 |

---

## 2. 不可违背的产品硬约束

修改任何代码前先读这一节，违反其中任何一条都算回归：

1. 真实照片、视频、主人描述是事实基础；AI 只负责理解、整理、关联。
2. 状态更新必须经过主人确认才写入。
3. 历史状态不可覆盖（体重追加、旧喜好置 inactive、快照保留）。
4. AI 推断不得冒充主人确认的事实（`source` 区分 `ai_inferred` / `owner_confirmed`）。
5. AI 生成内容必须明确标识，且不得混入真实 Life Memory（Phase 3 的关键约束）。
6. 健康只记录主人描述，不诊断、不荐药。
7. 不得为了演示生成虚假的宠物经历；没有数据就显示 "Not recorded yet"。
8. 不得破坏 M1–M3 已验收的功能、RLS 与私有 Storage 链路。
9. 产品语言只有英文（en-US）：界面、错误提示、AI 输出、SEO 文案不得出现中文。用户原始输入保持原语言。
10. 一个用户之间数据严格隔离：页面与接口都以 `pets.owner_id = auth.uid()` 为边界，非主人一律 404（不是 403）。

---

## 3. 代码结构

```
apps/web        Next.js 16.5.1 App Router + Tailwind v4（端口 3000）
apps/api        Next.js Route Handlers，runtime=nodejs，service_role 唯一写入口（端口 3001）
packages/shared 领域类型、AI 网关、life 业务、Supabase 客户端、训练数据
supabase/migrations  SQL 迁移（按文件名顺序执行）
scripts/        验收与评测脚本
docs/           审计与技术文档
```

### 3.1 关键模块

| 关注点 | 文件 |
| --- | --- |
| 领域类型（`LifeUpdateItem` 8 种 kind、`TimelineEntry`、`PendingUpdate`） | `packages/shared/types/life.ts` |
| AI 网关（角色→模型、schema 校验与一次修复、成本记录） | `packages/shared/lib/ai/gateway.ts` |
| 提示词（creation v1.1 / life-update v1.2 / memory v1.2，强制英文输出） | `packages/shared/lib/ai/prompts.ts` |
| AI 输出 zod schema | `packages/shared/lib/ai/schemas.ts` |
| 更新解析、归一化、事务写入、时间线、记忆查询 | `packages/shared/lib/life/updates.ts` |
| 待确认预览、稍后再说、只拒绝不写入 | `packages/shared/lib/life/studio.ts` |
| 单条记忆编辑 / 删除 | `packages/shared/lib/life/memories.ts` |
| 读模型 `getLifeDetail` / `listOwnerLives` / `discoverLives` / 签名 URL | `packages/shared/lib/life/queries.ts` |
| 提交校验（zod，服务端与前端共享） | `packages/shared/lib/life/validation.ts` |
| 主人鉴权 `requirePetOwner` | `packages/shared/lib/life/access.ts` |
| 浏览器调用 API（Bearer token） | `apps/web/src/lib/api-client.ts` |
| 服务端组件调用 API（转发访客 token） | `apps/web/src/lib/api-server.ts` |
| Studio 交互 | `apps/web/src/components/studio/studio-workspace.tsx` |
| 记忆卡片（可见性 / 里程碑 / 删除 / 溯源） | `apps/web/src/components/life/memory-card.tsx` |

### 3.2 页面

| 路由 | 说明 |
| --- | --- |
| `/` | 静态首页 |
| `/discover` | 公开生命发现页（`GET /api/discover`） |
| `/create` | 建档（AI 对话 + 确认） |
| `/my-lives` | 我的生命列表 |
| `/life/[id]` | Life Home（Phase 1 重构：快捷操作 / Recent memories / Milestones / Recent changes / Current State / 媒体 / 训练授权） |
| `/life/[id]/studio` | Life Studio（逐条确认、刷新恢复） |
| `/life/[id]/memories` | Life Timeline（月分组、版本列表；event 条目使用 `MemoryCard`） |
| `/settings` | 账户 6 个 section |
| `/login` `/signup` `/forgot-password` `/auth/reset-password` `/auth/callback` | 认证 |

### 3.3 API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET/POST | `/api/lives` | 列表 / 创建 draft |
| GET/PATCH/DELETE | `/api/lives/[id]` | 详情 / 整站可见性 / 级联删除 |
| POST/PATCH | `/api/lives/[id]/media` | 上传（图 8MB / 视频 50MB、**每生命 12 条上限**）/ 单张可见性 |
| POST | `/api/lives/[id]/cover` | 仅公开媒体可设封面 |
| POST | `/api/lives/[id]/studio` | 一次输入：先落库原文，再解析；更新只返回预览 |
| GET | `/api/lives/[id]/studio/pending` | **Phase 1 新增**：取回未确认的解析结果（非主人 404） |
| POST | `/api/lives/[id]/studio/confirm` | **Phase 1 扩展**：`items` + `skippedItemIds` + `rejectedItemIds` |
| GET | `/api/lives/[id]/memories` | 时间线（主人全量 / 访客仅公开） |
| PATCH/DELETE | `/api/lives/[id]/memories/[memoryId]` | **Phase 1 新增**：改文字 / 单独公开 / 里程碑 / 删除 |
| POST | `/api/lives/[id]/query` | 记忆问答（evidence 由服务端按真实记录核对） |
| GET/POST | `/api/lives/[id]/consent` | 训练授权 |
| GET | `/api/discover` | 公开发现页 |
| POST | `/api/create/analyze` `/api/create/confirm` | 建档解析 / 确认 |
| GET/PATCH | `/api/account/profile`、`GET /api/account/export` | 账户 |
| GET | `/api/ai/status` | AI 配置是否可用 |

---

## 4. 数据库事实

### 4.1 表（15 张）

`profiles`、`pets`、`pet_identity`、`pet_appearance`、`pet_media`、`life_inputs`、`life_events`、`state_records`、`current_conditions`、`pet_preferences`、`life_snapshots`、`ai_suggestions`、`ai_call_logs`、`training_consents`、`training_samples`。

要点：

- 原始输入与结构化记录分离：`life_inputs.ai_output` 存模型结果，`applied_at` 标记是否已写入业务表。
- 事务写入只有两个函数：`finalize_life`（建档）、`apply_life_update`（更新）。二者 `revoke` 后仅 `service_role` 可执行，**不要**在应用层拼多表写入替代它。
- `life_events.event_type` 没有 check 约束，实际值：`daily/outing/travel/growth/anniversary/health_event/other/life_created/identity_updated/health_observation/health_recovered`。
- `life_snapshots` 有 `unique(pet_id, version)`；`pet_preferences` 用 `is_active` + 唯一活跃索引保留历史。
- `ai_suggestions` 目前**零代码引用**（空转表）。Phase 1 没有启用它，是否废弃仍未定（见 §10）。
- `life_inputs.idempotency_key` 目前未被使用；防重复提交现在靠 `applied_at` + 前端禁用。

### 4.2 RLS 与隐私边界

- 业务表按 `pets.owner_id = auth.uid()` 授权；匿名可读仅限公开生命体的 `pets` / `pet_identity` / `pet_appearance(confirmed_at not null)` / `pet_media(public)` / `life_events(public)` / `state_records`（仅 `weight`、`personality_trait`）。
- `life_inputs`、`life_snapshots`、`current_conditions`、`pet_preferences`、`ai_call_logs`、`training_*` 不对匿名开放。
- Storage：`pet-media` 私有 bucket，无匿名/普通用户策略，全部走服务端签名 URL（1 小时）。
- 原始文字（`life_inputs.raw_text`）只对主人返回；访客拿到的 `source_text` 恒为 `null`。

### 4.3 迁移方式（重要）

- 迁移文件在 `supabase/migrations/`，历史上通过 Supabase **Management API** 执行。
- 当前环境：`.env.local` 的 `SUPABASE_DB_URL` 为**空**，没有 Supabase CLI，也没有 Management API token，`psql` 未安装。
  → **当前无法直接执行 DDL**。要么找产品要连接串 / token，要么继续用现有列承载新语义（Phase 1 就是这么做的）。
- 因此 Phase 1 没有新增任何列，新增语义落在已有 jsonb 上（见 §6.1）。做 Phase 2/3 前必须先解决迁移通道，否则 `visual_generations` 无法建表。

---

## 5. 本地开发与验收

### 5.1 启动

```bash
npm run dev:api    # http://localhost:3001
npm run dev:web    # http://localhost:3000
```

### 5.2 环境变量（`.env.local`）

Supabase：`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`、`SUPABASE_MEDIA_BUCKET`。
AI：`AI_PROVIDER=siliconflow`、`AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL_UNDERSTANDING=deepseek-ai/DeepSeek-V3.2`、`AI_MODEL_VISION=Qwen/Qwen3-VL-8B-Instruct`、`AI_TIMEOUT_MS`、`AI_CNY_PER_USD`。
其他：`EVERPAW_TEST_EMAIL`（默认 `everpaw.verify@example.com`）、`EVERPAW_TEST_PASSWORD`（默认 `everpaw-verify-2026`）。
密钥只在服务端使用，前端只允许 `NEXT_PUBLIC_*`。

### 5.3 验收命令

```bash
npm run typecheck
npm run build

# 需先起 3000/3001
EVERPAW_BASE_URL=http://localhost:3000 EVERPAW_API_BASE_URL=http://localhost:3001 npm run verify:m1
EVERPAW_BASE_URL=http://localhost:3000 EVERPAW_API_BASE_URL=http://localhost:3001 npm run verify:m2
EVERPAW_BASE_URL=http://localhost:3000 EVERPAW_API_BASE_URL=http://localhost:3001 npm run verify:m3
EVERPAW_BASE_URL=http://localhost:3000 EVERPAW_API_BASE_URL=http://localhost:3001 npm run verify:m4a
```

最近一次结果（2026-12-16）：`m1` 30 通过 / 2 跳过（未给照片）、`m2` 41 通过、`m3` 31 通过、`m4a` 29 通过，`typecheck` 与 `build` 通过。所有脚本末尾会清理自己创建的宠物数据。

脚本约定：直接读 `.env.local`、`service_role` 走 PostgREST 断言、必带清理逻辑（`finally` 里删 pets）。新增断言时沿用这个结构，不要引入 fixture 灌库来"过测试"。

### 5.4 发布（仅英文站）

1. `npm run typecheck` + `npm run build`
2. `npx --no-install vercel deploy --prod -p everpaw-api -y`
3. `npx --no-install vercel deploy --prod -p everpaw-web -y`
4. 线上跑 `verify:m1/m2/m3`（`EVERPAW_BASE_URL=https://everpaw-web.vercel.app`、`EVERPAW_API_BASE_URL=https://everpaw-api.vercel.app`）

Trae 上的 `everpaw` / `everpaw-api` 站点已冻结，不再部署。

---

## 6. Phase 1 已实现内容与实现决策

### 6.1 没有 DDL 的替代方案

| 需求 | 实际落点 |
| --- | --- |
| 里程碑标记 | `life_events.data->>'featured' = 'true'`（PostgREST 过滤写法：`.eq("data->>featured", "true")`） |
| 确认结果留痕 | `life_inputs.applied_output = { decisions: [{id, action}] }`（只有"一条都不接受"时单独写；有接受项时由 RPC 写 payload） |
| 文档里的 `source_input_id`（appearance/snapshots） | 未加列。当前可溯源的对象：`life_events`、`state_records`、`current_conditions`、`pet_preferences` 都已有 `source_input_id`；`pet_appearance` 尚无 |
| `attachment_media_ids` | 未加列；附件 id 仍由前端随请求传 `attachmentIds`，只作为解析上下文 |

### 6.2 「稍后再说」的实现（易被误解，务必先看）

`apply_life_update` 只要收到 `input_id` 就会把该输入标记为已应用，无法在一次输入里做"部分写入 + 其余保留"。所以：

- 接受 → 走 `apply_life_update`，原输入 `applied_at` 被置位。
- 稍后再说 → 把被跳过的条目**复制成一条新的 `life_inputs`**：同一段 `raw_text`、`status='processed'`、`ai_output.carried_from` 指向原输入、`applied_at` 为空。
- 于是 `GET /studio/pending` 天然能跨刷新/跨会话恢复，且不新增表。
- 一条都不接受（全拒绝）→ 直接更新原输入 `applied_at` + `applied_output.decisions`，不写任何业务表。

### 6.3 Life Home 的变化（改这里容易回归）

- `getLifeDetail` 的 `moments`：主人拿全部事件（含 private，限 8 条），访客只拿 public（限 6 条）。
- 新增 `milestones`（`data.featured`）与 `pendingInputId`（仅主人）。
- `preferences` 已加 `is_active = true` 过滤——**这是 Phase 1 顺手修的 bug**（旧代码会把已失效的旧喜好也展示出来），不要退回去。
- 未接入生成肖像前，Home **不放**任何肖像占位或假图。

### 6.4 单条记忆接口

- `PATCH /api/lives/[id]/memories/[memoryId]`：`description` / `visibility` / `is_featured`，至少一项；里程碑写 `data` 合并，不动其他 data 字段。
- `DELETE`：只删该行，体重、健康、其他记忆、历史快照不受影响。
- 均先 `requirePetOwner`，非主人 404。

---

## 7. 下一步：Phase 2（Life Timeline + Life Evolution）

按 `docs/m4-phase0-audit.md` §11 Phase 2 执行。落地顺序建议：

### 2.1 时间线查询能力（api + shared）

- 扩展 `getLifeTimeline`（`packages/shared/lib/life/updates.ts`）或新拆 `timeline.ts`：
  - 类型筛选：`event` / `weight` / `condition` / `photo`（含后续 `generated`）。
  - 时间区间：`from` / `to`（用 `occurred_at`）。
  - 关键词搜索：`life_events.description` + `pet_media.alt_text`（避免跨表 or 复杂化，可先只搜事件）。
  - 游标：沿用 `occurred_at desc` + `lt`。
- `GET /api/lives/[id]/memories` 接收 query 参数并透传；访客仍只能 public。
- 现状 `TimelineEntry` 已含 `is_featured` / `source_input_id` / `source_text`，不要再造一套类型。

### 2.2 时间线 UI

- `apps/web/src/app/life/[id]/memories/page.tsx` 现在全部是 RSC。筛选条与搜索需要客户端组件：
  建议新增 `apps/web/src/components/life/timeline-controls.tsx`（`useSearchParams` + `router.replace`），页面保持 RSC 读 `searchParams`。
- 单条详情已由 `MemoryCard` 承担（溯源、可见性、里程碑、删除）；照片/体重条目仍是无操作卡片，若要支持照片删除，复用 `MediaManager` 的接口而不是新写。
- 空态文案：主人 / 访客分开，参考现有写法。

### 2.3 Evolution 聚合（api + shared）

- 新增 `packages/shared/lib/life/evolution.ts`：
  - 体重序列：直接读 `state_records(field='weight', is_valid)`，**不插值、不补点**。
  - 外貌历次：`pet_appearance` 按 `created_at` 倒序（注意目前只有 `summary/features/source`，没有 `source_input_id`）。
  - 行为变化：`state_records(field='behavior_observation')`。
  - 喜好变化：`pet_preferences` 全量（含 inactive）按 `created_at` 分组，标注当前 active。
  - 生命阶段：**派生，不落库**（审计 §12.2 #5 的默认建议）。
- `GET /api/lives/[id]/evolution`：主人可读全部；访客只能拿公开事件与体重摘要（与现有 RLS 语义一致）。

### 2.4 `/life/[id]/evolution` 页面

- 数据为空时每个区块都显示 "Not recorded yet"，不得出现占位图或编造数值。
- 视觉沿用现有暖色编辑风（`border-line/80 bg-surface`、`font-display`、`text-accent`），不要引入仪表盘式表格。

### 2.5 验收脚本 `verify:m4b`

- 结构照抄 `scripts/verify-m4a.mjs`；必须断言：筛选条数与 SQL 计数一致、访客看不到 private、体重点数等于表内行数、空数据不出现编造值。
- 在根 `package.json` 挂 `verify:m4b`。

### Phase 2 验收标准（摘自审计文档）

- 时间线可按类型筛选，筛选结果条数与 SQL 计数一致；访客看不到 private 条目。
- 体重曲线只绘制真实记录点；只有 1 条时显示单点 + 说明。
- 外貌 / 行为 / 喜好各自展示「最近一次变化」与历史列表，数据全部来自表内记录。
- 无数据的生命体：进化页每个区块都是 "Not recorded yet"。
- `verify:m1..m3` + `verify:m4a` 全绿。

---

## 8. Phase 3 前置信息（已确认，但还没写代码）

- 供应商：阿里云百炼 `wan2.6-i2v-flash`，新加坡国际站（`dashscope-intl`），异步调用需 `X-DashScope-Async: enable`。
- 参数：720P、`parameters.audio=false`、固定 5 秒（2–15 秒支持，留配置）；成本 ≈ ¥0.92/条。
- 配额（唯一成本闸门，必须服务端校验）：每生命每月 4 次、每日 2 次；按 `pet_id` 计数；供应商失败不计入、重试计入。
- 生成资产独立计数，不占「12 条真实素材」额度；不限制留存数量，但需记录 `size_bytes`。
- 必须先解决的阻塞：**迁移通道**（要建 `visual_generations` 表），以及真实 Key 的小批量连通性验证。未验证前不得写任何 Mock 结果。

---

## 9. 已知缺口与风险

| 项 | 说明 |
| --- | --- |
| 迁移通道不可用 | 无 DB 连接串 / CLI / token；Phase 3 必须解决，Phase 2 若只是想加索引也需要 |
| `updates.ts` 仍偏重（≈900 行） | Phase 1 只抽出了 `studio.ts` / `memories.ts`，parse / apply / timeline / memory-query 仍在一个文件 |
| `ai_suggestions` 空转 | 无读写代码；要么 Phase 2 启用，要么明确废弃 |
| `life_inputs.idempotency_key` 未使用 | 重复提交目前靠 `applied_at` + 前端禁用；并发确认理论上仍可能双写（`apply_life_update` 内没有幂等键） |
| `pet_appearance` 无溯源列 | 外貌变化无法逐条指回原始输入 |
| `rate-limit.ts` 是进程内内存计数 | Vercel 多实例下不精确 |
| 未做 375/390 真机视口验收 | Phase 4 统一处理 |
| 线上数据分布未知 | 未连生产库统计，Evolution 首屏策略可能需调整 |

---

## 10. 待产品确认（未确认时按「默认建议」执行）

来源：`docs/m4-phase0-audit.md` §12.2。

| # | 问题 | 默认建议 |
| --- | --- | --- |
| 1 | 源照片删除后生成资产如何处理 | 转私密 + 标记 source missing，不静默删除 |
| 2 | 生成肖像能否出现在公开主页 | 默认仅主人可见，主人显式公开 |
| 3 | 单条记忆能否单独公开 | 支持（**Phase 1 已实现**） |
| 4 | 里程碑定义方式 | 主人手动标记（**Phase 1 已按此实现**；AI 建议后确认留待后续） |
| 5 | 生命阶段是否落库 | 派生，不落库 |
| 6 | 时间线是否从 `/memories` 改名 `/timeline` | 改名 + 308 重定向（本期改动成本最低） |
| 7 | 是否做记忆之间显式关联 | 延后 |
| 8 | `ai_suggestions` 如何处理 | Phase 2 不做上下文建议则标记废弃 |
| 9 | 单次解析上限（10 条 / 分类 2–4 条） | 保持上限 + 分批确认 |
| 10 | 配额耗尽的体验 | 拒绝 + 明确下次可用时间，付费体系延后 |

---

## 11. 不要碰的东西

- `finalize_life` / `apply_life_update` 的语义与权限（`revoke` + 仅 service_role）。要改行为先改迁移文件并说明回滚方案。
- `pet-media` 私有 bucket 与签名 URL 链路（1 小时）；不要把 bucket 设成 public。
- `requirePetOwner` 的「非主人 404」策略。
- 浏览器不直连数据库：页面一律经 `apiGet` → `apps/api`，API 用 `getUserFromRequest` 的 Bearer token 鉴权，不读 Cookie。
- 已验收的 M1/M2/M3 行为：体重追加、恢复关闭原观察、行为不升级为性格、公开时间线只含 public、他人/匿名 404/401。

---

## 12. 接手后第一次检查清单

```bash
cd /Users/mia/Coding/Everpaw
git status --short          # 73 个未提交变更，先看清楚再决定怎么提交
npm install                 # 如 node_modules 不完整
npm run typecheck && npm run build
npm run dev:api & npm run dev:web &
EVERPAW_BASE_URL=http://localhost:3000 EVERPAW_API_BASE_URL=http://localhost:3001 npm run verify:m4a
```

四条命令全绿，说明环境与 Phase 1 基线一致，可以开始 Phase 2。