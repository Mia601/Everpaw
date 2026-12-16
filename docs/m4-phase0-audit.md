# Everpaw M4（Living Life Experience）Phase 0 审计报告

> 只读审计。审计时间：2026-12-16。审计对象：`/Users/mia/Coding/Everpaw` 当前磁盘代码。
> 本报告只陈述事实与差距，不含任何代码改动。所有结论均可在列出的文件路径中找到依据。
> 任务书要求「不要假设项目中存在尚未检查的表、接口或功能」，因此下文只写已核实的对象。

---

## 0. 结论摘要

| 维度 | 结论 |
| --- | --- |
| 数据层 | 已满足 M4 的 7 条硬约束中的 6 条：原始输入与结构化记录分离、历史不覆盖、来源标记、确认状态、用户隔离、真实素材与 AI 结果分离（`source` 枚举区分 `ai_inferred` / `owner_confirmed`） |
| 写入链路 | 已是「AI 只产出建议 → 主人确认 → 单个事务写入」，M4 不需要推翻，需要**补逐条决策与可恢复的确认面板** |
| 最大缺口 | ① 没有 Visual Generation（表、适配器、任务、UI 全无）；② 没有 Life Evolution 页面；③ 确认面板是「全选或全弃」，且刷新即丢失；④ 时间线无筛选/搜索/单条编辑 |
| 可以直接复用 | `apply_life_update` 事务函数、`life_inputs` 原始输入层、`ai` 网关与 zod schema、`getLifeDetail` / `getLifeTimeline`、媒体上传与签名 URL 链路、RLS 与私有 Bucket、验收脚本骨架 |
| 必须新增 | `visual_generations`（或等价）、生成资产与真实素材的物理隔离、`life_events` 的里程碑标记、`life_inputs` 的确认结果留痕、`life_snapshots.source_input_id` |
| 不应改动 | 现有四层模型（Identity / Current State / Life Memory / Life Version）、`apply_life_update` 语义、RLS 策略、媒体安全链路、API 鉴权边界 |
| 阻塞项 | Phase 3 依赖真实视频生成供应商与预算；在供应商未确定前不得写 Mock，只能做接口预留 |

一句话判断：**M3 的地基可以直接承载 M4；M4 的工作量集中在「确认面板的可控性」「时间线与进化的可读性」「生成资产的独立通道」三处。**

---

## 1. 当前系统架构

### 1.1 运行形态

```
                        ┌──────────────────────────────────────┐
  Browser               │  apps/web  (Next.js 16.5.1 App Router)│
  Supabase session  ───▶│  RSC 页面 + 少量客户端组件            │
  (anon key)            └───────────────┬──────────────────────┘
                                        │ fetch + Authorization: Bearer <access token>
                                        ▼
                        ┌──────────────────────────────────────┐
                        │  apps/api  (Next.js Route Handlers)  │
                        │  runtime: nodejs, maxDuration 30–60s │
                        └───────────────┬──────────────────────┘
                                        │ service_role（唯一写入口）
                                        ▼
             ┌──────────────────────────────────────────────────────┐
             │ Supabase Postgres（15 表 + 2 RPC + 3 视图 + RLS）    │
             │ Supabase Storage：pet-media（private，签名 URL 1h）  │
             └──────────────────────────────────────────────────────┘
```

- npm workspaces：`apps/web`、`apps/api`、`packages/shared`。
- 鉴权边界：浏览器持有 Supabase 会话，API 通过 `getUserFromRequest`（Bearer Token）识别用户；API 不读 Cookie（[auth.ts](file:///Users/mia/Coding/Everpaw/packages/shared/lib/supabase/auth.ts)）。
- 数据访问：页面一律经 `apiGet` 调 `apps/api`；`apps/web` 只用 Supabase 判断「当前访客是谁」。
- 线上：前端 `https://everpaw-web.vercel.app`，API `https://everpaw-api.vercel.app`。

### 1.2 代码分层

| 层 | 位置 | 职责 |
| --- | --- | --- |
| 领域类型 | [types/life.ts](file:///Users/mia/Coding/Everpaw/packages/shared/types/life.ts) | `LifeDraft`、`LifeUpdateItem`（8 种 kind）、`TimelineEntry`、`MemoryAnswer`、`LifeTimeline` |
| AI 网关 | [ai/gateway.ts](file:///Users/mia/Coding/Everpaw/packages/shared/lib/ai/gateway.ts) | 角色→模型解析、json_schema→json_object 回退、schema 校验失败后的一次修复、token/成本记录 |
| AI 提示词 | [ai/prompts.ts](file:///Users/mia/Coding/Everpaw/packages/shared/lib/ai/prompts.ts) | creation v1.1 / life-update v1.2 / memory v1.2，**已强制英文输出** |
| AI 输出 schema | [ai/schemas.ts](file:///Users/mia/Coding/Everpaw/packages/shared/lib/ai/schemas.ts) | 5 个 zod schema，全部数组分类 + 数量上限 |
| 记忆写入 | [life/updates.ts](file:///Users/mia/Coding/Everpaw/packages/shared/lib/life/updates.ts) | 解析、条目归一化、恢复命中校验、事务写入、时间线、记忆查询（893 行，职责偏重） |
| 读模型 | [life/queries.ts](file:///Users/mia/Coding/Everpaw/packages/shared/lib/life/queries.ts) | `listOwnerLives`、`discoverLives`、`getLifeDetail`、`signedUrlMap` |
| 权限 | [life/access.ts](file:///Users/mia/Coding/Everpaw/packages/shared/lib/life/access.ts) | `requirePetOwner`：非主人一律 404 |
| 限流 | [lib/rate-limit.ts](file:///Users/mia/Coding/Everpaw/packages/shared/lib/rate-limit.ts) | 进程内内存计数（非共享存储） |
| 训练数据 | [training/*](file:///Users/mia/Coding/Everpaw/packages/shared/lib/training/samples.ts) | 授权、策略版本、样本沉淀（仅创建链路） |

---

## 2. 数据库结构

### 2.1 ER（仅真实存在的关系）

```
auth.users
 ├─1:1─ profiles
 ├─1:N─ pets(owner_id)                    ← visibility(private|public), status(draft|active)
 │       ├─1:1─ pet_identity
 │       ├─1:N─ pet_appearance        (source: owner_text|ai_vision|owner_confirmed)
 │       ├─1:N─ pet_media             (visibility, media_type image|video)
 │       │        ▲ pets.cover_media_id ──FK──┘ (on delete set null)
 │       ├─1:N─ life_inputs           (raw_text, status, ai_output, applied_at, applied_output)
 │       │        ▲ source_input_id ── 来自 state_records / life_events / current_conditions / pet_preferences
 │       ├─1:N─ life_events           (event_type 无 check, occurred_at, data jsonb, visibility)
 │       ├─1:N─ state_records         (category check, field 自由, value_number/value_text, source, is_valid)
 │       ├─1:N─ current_conditions    (status observing|resolved)
 │       ├─1:N─ pet_preferences       (is_active, source_input_id)
 │       ├─1:N─ life_snapshots        (version, snapshot_data, reason, created_by)
 │       ├─1:N─ ai_suggestions        ← 无任何代码引用（空转表）
 │       └─1:N─ training_consents ─1:N─ training_samples
 └─1:N─ ai_call_logs (user_id/pet_id/input_id, 全部 on delete set null)
```

### 2.2 表清单与事实

| 表 | 关键约束/索引 | M4 关注点 |
| --- | --- | --- |
| `profiles` | 1:1 auth.users，`display_name` | 账户层；无偏好字段（体重单位存在 `auth.users.user_metadata.weight_unit`） |
| `pets` | `visibility`、`status`、`cover_media_id`；`pets_owner_idx`、`pets_public_idx` | Life 主表；无「生命阶段」「里程碑」字段 |
| `pet_identity` | `gender` check、`estimated_age_years` 0–60 | 相对稳定，修正写 `identity_updated` 事件 |
| `pet_appearance` | `source` 三值枚举、`confidence`、`confirmed_at` | **无 `source_input_id`**，外貌变化无法逐条溯源到输入 |
| `pet_media` | `media_type` image/video、`visibility`、`alt_text`、`ai_analysis` | 单一来源（主人上传）；**无「AI 生成」标记位** |
| `life_inputs` | `status`(received/processing/processed/failed)、`applied_at`、`applied_output`、`idempotency_key` | 原始输入层已具备；`idempotency_key` 目前**未被使用** |
| `life_events` | `event_type` **无 check 约束**；实际值：`daily/outing/travel/growth/anniversary/health_event/other/life_created/identity_updated/health_observation/health_recovered` | 记忆的基础；无 featured/milestone 标记 |
| `state_records` | `category` check(body/build/appearance/health/behavior/preference/emotion/other)；`field` 自由；`source` 四值；`is_valid` | 体重历史与长期特征都在这里；无「临时观察 vs 长期特征」显式列 |
| `current_conditions` | `status` observing/resolved | 健康观察，默认私密 |
| `pet_preferences` | `category` check；`is_active` + `pet_preferences_active_idx` | 喜好变化可追溯（旧值置 inactive 保留） |
| `life_snapshots` | `unique(pet_id, version)` | **无 `source_input_id`**，版本只能靠 `reason` 文本反推触发动因 |
| `ai_suggestions` | 完整 RLS | **无任何代码读写**，M4 若不用应明确废弃 |
| `ai_call_logs` | `status`、成本、token、`request_hash` | 已可支撑生成成本核算的雏形（但没有视频任务维度） |
| `training_consents` / `training_samples` | 唯一活授权索引；样本四段分离（raw / ai / owner / final） | 样本仅创建链路写入，`locale` 硬编码 `zh-CN` |

### 2.3 RPC 与视图

| 对象 | 语义 | 权限 |
| --- | --- | --- |
| `finalize_life(pet_id, payload)` | 创建事务：写 pets / identity / appearance / weight / preferences / personality / 事件 / V1 快照 | `revoke` 后仅 `service_role` |
| `apply_life_update(pet_id, payload)` | 更新事务：身份修正、体重追加、行为观察、外貌、健康观察、恢复、喜好、事件、快照、`life_inputs.applied_at` | 同上 |
| `active_training_consents` / `training_samples_pending` / `training_dataset_v1` | 训练授权与数据集出口（含脱敏函数） | 仅 service_role |
| `set_updated_at`、`handle_new_user`、`redact_personal_info` | 触发器与工具函数 | — |

### 2.4 RLS 摘要

- 全部业务表按 `pets.owner_id = auth.uid()` 授权。
- 匿名可读仅限：`pets`（public+active）、`pet_identity`、`pet_appearance`（`confirmed_at is not null`）、`pet_media`（public）、`life_events`（public）、`state_records`（仅 `weight` / `personality_trait` 且 `is_valid`）。
- `life_inputs`、`life_snapshots`、`ai_suggestions`、`current_conditions`、`pet_preferences`、`ai_call_logs`、`training_*` 不对匿名开放。
- Storage：`pet-media` 私有，无匿名/普通用户策略，全部经服务端签名 URL（1 小时）。

---

## 3. 页面与 API 清单（真实存在）

### 3.1 页面

| 路由 | 文件 | 登录 | 数据来源 | 四态 |
| --- | --- | --- | --- | --- |
| `/` | [page.tsx](file:///Users/mia/Coding/Everpaw/apps/web/src/app/page.tsx) | 否 | 静态内容 | 无（静态） |
| `/discover` | [discover/page.tsx](file:///Users/mia/Coding/Everpaw/apps/web/src/app/discover/page.tsx) | 否 | `GET /api/discover` | loading 有（`loading.tsx`）、empty 有、error 部分 |
| `/login` `/signup` `/forgot-password` `/auth/reset-password` `/auth/callback` | `app/**` | 否 | Supabase 直连 | 组件内 pending/error |
| `/create` | [create/page.tsx](file:///Users/mia/Coding/Everpaw/apps/web/src/app/create/page.tsx) | 是 | `/api/ai/status`、`/api/lives`(POST draft)、`/api/create/*` | 组件内四态 |
| `/my-lives` | [my-lives/page.tsx](file:///Users/mia/Coding/Everpaw/apps/web/src/app/my-lives/page.tsx) | 是 | `GET /api/lives` | 空态 + 错误态；无骨架屏 |
| `/life/[id]` | [life/[id]/page.tsx](file:///Users/mia/Coding/Everpaw/apps/web/src/app/life/[id]/page.tsx) | 按可见性 | `GET /api/lives/:id`、`:id/consent` | 404 兜底；无 loading |
| `/life/[id]/studio` | [studio/page.tsx](file:///Users/mia/Coding/Everpaw/apps/web/src/app/life/[id]/studio/page.tsx) + [studio-workspace.tsx](file:///Users/mia/Coding/Everpaw/apps/web/src/components/studio/studio-workspace.tsx) | 是（owner） | `:id/studio`、`:id/studio/confirm`、`:id/media` | 组件内四态（含 retryable 失败态） |
| `/life/[id]/memories` | [memories/page.tsx](file:///Users/mia/Coding/Everpaw/apps/web/src/app/life/[id]/memories/page.tsx) | 按可见性 | `GET /api/lives/:id/memories` | 空态有；无过滤/搜索 |
| `/settings` | [settings/page.tsx](file:///Users/mia/Coding/Everpaw/apps/web/src/app/settings/page.tsx) + [settings-panel.tsx](file:///Users/mia/Coding/Everpaw/apps/web/src/components/settings/settings-panel.tsx) | 是 | `/api/account/profile`、`/api/lives` | 6 个 section：Profile / Security / Preferences / Privacy / Your data / Account |
| `/not-found` `/error` | `app/not-found.tsx`、`app/error.tsx` | — | — | 全局兜底 |

### 3.2 API

| 方法 | 路径 | 行为要点 |
| --- | --- | --- |
| GET/POST | `/api/lives` | 列表 / 创建 `draft`（照片从第一张起归属同一 Pet ID） |
| GET/PATCH/DELETE | `/api/lives/[id]` | 读详情 / 整站可见性（并把全部媒体同步）/ 级联删除 + Storage 清理 |
| POST/PATCH | `/api/lives/[id]/media` | 上传（文件头嗅探、图 8MB/视频 50MB、**每生命上限 12 条**、视觉理解失败不影响保存）/ 单张可见性 |
| POST | `/api/lives/[id]/cover` | 仅公开媒体可设封面 |
| POST | `/api/lives/[id]/studio` | 先落 `life_inputs`，AI 判定 update/query/chat；失败置 `failed` 并回 `retryable` |
| POST | `/api/lives/[id]/studio/confirm` | 幂等（`applied_at`）→ `apply_life_update` 单事务写入 |
| GET | `/api/lives/[id]/memories` | 时间线（主人 120 条 + 60 体重 + 20 版本；访客仅 public） |
| POST | `/api/lives/[id]/query` | 记忆检索，evidence 由服务端核对 |
| GET/PATCH | `/api/lives/[id]/consent` | 训练授权 |
| POST | `/api/create/analyze`、`/api/create/confirm` | 建档解析 / `finalize_life` 事务 + 训练样本沉淀 |
| GET | `/api/discover` | 公开列表（名字/简介/品种 + 物种 + 游标） |
| GET | `/api/ai/status` | AI 是否配置 |
| GET/PATCH | `/api/account/profile` | 档案读 / 显示名写 |
| GET | `/api/account/export` | 账户级 JSON 全量导出（10 张 pet 级表 + profiles + training_samples + ai_call_logs + 媒体临时下载链接） |

统一响应 `{ ok, data | error }`；**错误只有英文 `message`，没有稳定 `code`**。限流全部为进程内内存计数。

---

## 4. M3 已有功能 ↔ M4 需求映射

### M4.1 Life Home

| 需求 | 现状 | 判定 |
| --- | --- | --- |
| 真实宠物主视觉 | `photos[0]` 作为 16:10 Hero；视频封面自动静音循环（[page.tsx#L93-L108](file:///Users/mia/Coding/Everpaw/apps/web/src/app/life/[id]/page.tsx#L93-L108)） | 已有 |
| 已保存的动态肖像 | 无任何生成能力 | **缺失** |
| 宠物身份信息 | Hero 副标题 + 侧栏 Identity（品种/性别/年龄/第一次记录） | 已有 |
| 当前状态 | Current State 卡片（体重 + 体态）+ 主人可见「观察中」 | 已有，缺「最近变化」 |
| 最近生活记忆 | Moments 仅取**公开**事件 ≤6 条，且排除 `identity_updated`（[queries.ts#L324-L332](file:///Users/mia/Coding/Everpaw/packages/shared/lib/life/queries.ts#L324-L332)） | 部分（主人看不到自己的私密近期记忆） |
| 最近状态变化 | 无独立区块 | **缺失** |
| 重要生命事件 | 无里程碑概念 | **缺失** |
| 快捷操作 | Keep recording / Life timeline / MediaManager / 可见性 / 删除 / 训练授权 | 部分（缺「上传照片」「更新体重」直达） |
| 不做 SaaS Dashboard | 已是编辑式单列 + 侧栏 | 达标 |

### M4.2 Life Studio

| 需求 | 现状 | 判定 |
| --- | --- | --- |
| 自然语言输入 + 附件 | 文本 + 最多 6 张图/视频，先上传再随消息解析 | 已有 |
| 识别多条独立事件 | `normalizeAiItems` 按 8 个类别展开，上限 10 条 | 已有 |
| 提取状态更新建议 | weight / identity / appearance / preference / behavior | 已有 |
| 区分临时观察与长期特征 | 服务端把 behavior 写成 `behavior_observation`，人格只在创建时写 `personality_trait`（[updates.ts#L183-L195](file:///Users/mia/Coding/Everpaw/packages/shared/lib/life/updates.ts#L183-L195)） | 已有（但 UI 未显式标注） |
| 区分主人报告与 AI 推断 | DB 有 `source` 枚举；UI 无标签 | 数据有 / UI 缺 |
| 提取事件发生时间 | 模型给 `occurred_at`，服务端未来时间丢弃并回落 `now()` | 已有（无手动改时间入口） |
| 关联已有记忆 | 仅「恢复」可命中 open condition；无其他关联 | 部分 |
| 逐条编辑 | `ItemBody` 按 kind 渲染可编辑字段 | 已有 |
| 逐条确认 | **只能整批 confirm** | **缺失** |
| 逐条拒绝 | 通过 `removeItem` 从待确认队列移除 | 已有（等价拒绝，但无记录） |
| 跳过 | 无「保留待定」状态 | **缺失** |
| 原始输入保存、失败可重试 | 先写 `life_inputs` 再调模型；失败 `status=failed` + `retryable` | 已有 |
| 刷新后可继续确认 | 待确认条目只存在客户端 state 与 `life_inputs.ai_output`，**无读取接口** | **缺失** |

### M4.3 Life Timeline

| 需求 | 现状 | 判定 |
| --- | --- | --- |
| 照片 / 视频 | `photo:${id}` 条目 + 内嵌播放 | 已有 |
| 文字记忆 / 成长 / 重要事件 | `event:*` 条目 + `EVENT_LABEL` | 已有 |
| 状态变化 | 体重条目（含与上次差值） | 部分（身份修正只显示一句通用文案） |
| 已保存动态视觉资产 | 无 | **缺失** |
| 时间筛选 | 仅按月分组，无区间筛选 | 部分 |
| 类型筛选 | 无 | **缺失** |
| 搜索 | 无 | **缺失** |
| 详情查看 | 无独立详情路由/抽屉 | **缺失** |
| 可追溯到原始输入 | DB 有 `source_input_id`，**接口与 UI 都未暴露** | 数据有 / 展示缺 |

### M4.4 Living Portrait

全部缺失：无表、无适配器、无任务、无 UI、无 Webhook、无评分、无删除策略。当前 AI 能力只覆盖文本理解与单图视觉理解（[ai/analyze.ts](file:///Users/mia/Coding/Everpaw/packages/shared/lib/ai/analyze.ts)），模型注册表 [models.ts](file:///Users/mia/Coding/Everpaw/packages/shared/lib/ai/models.ts) 中 `ModelCapability` 虽含 `"video"` 能力标记，但**没有任何视频生成调用实现**。

### M4.5 Life Evolution

| 需求 | 现状 | 判定 |
| --- | --- | --- |
| 体重变化 | `state_records` 全量保留；`getLifeDetail.weightHistory` 取最近 12 条；页面只渲染当前值 | 数据有 / 视图缺 |
| 外貌变化 | `pet_appearance` 追加式，但只取最新一条（`limit(1)`） | 数据有 / 视图缺 |
| 行为变化 | `state_records(behavior_observation)` 追加式 | 数据有 / 视图缺 |
| 喜好变化 | `pet_preferences` 有 `is_active` 历史 | 数据有 / 视图缺 |
| 重要事件 | `life_events` | 数据有 / 视图缺 |
| 生命阶段 | 无 | **缺失** |
| 历史快照 | `life_snapshots` + 时间线底部版本列表 | 部分 |
| 无数据时显示 Not recorded yet | 仅零散出现（"Not recorded yet" / "Not described yet" / "Unknown"） | 部分 |

### M4.6 Life Movie

数据基础（照片、视频、事件、输入）已存在；无导出、无合成、无预留接口。

---

## 5. 可以直接复用的资产

### 5.1 服务端（不改语义即可复用）

| 资产 | 复用方式 |
| --- | --- |
| `apply_life_update` | M4 全部状态更新继续走它；只需扩展 payload 而不改函数主体 |
| `finalize_life` | 建档不变 |
| `life_inputs.raw_text` + `applied_at` | 原始输入追溯与幂等锚点，直接作为「记忆可溯源」的证据链 |
| `getLifeDetail` / `getLifeTimeline` | Life Home 与 Timeline 的读模型基线，按需加字段 |
| `signedUrlMap` | 生成资产同样用私有 Bucket + 签名 URL |
| `requirePetOwner` | 所有新接口沿用「非主人 404」 |
| `callStructured` | 任何新 AI 任务（阶段总结、里程碑建议）直接复用网关与 schema 校验 |
| `rateLimit` / `rateLimitResponse` | 新接口沿用（注意 9.3 的已知缺陷） |
| `friendlyDbError` + zod 校验 | 新接口沿用 |
| `captureCreationSample` | 可扩展为 `captureStudioSample`（当前只覆盖创建） |

### 5.2 前端可复用组件

| 组件 | 位置 | M4 用途 |
| --- | --- | --- |
| `StudioWorkspace` | `components/studio/studio-workspace.tsx`（1077 行） | 保留消息流 + 预览结构，改为「逐条决策」 |
| `ItemBody` | 同文件 L790+ | 8 种条目的编辑控件，直接复用 |
| `MemoryCard` | 同文件 L660+ | 记忆查询结果，可直接搬到 Home 侧栏 |
| `MediaManager` | `components/life/media-manager.tsx` | 上传/可见性/封面，增加「从这张照片生成肖像」入口 |
| `LifeActions` | `components/life/life-actions.tsx` | 可见性与删除 |
| `ShareButton` | `components/life/share-button.tsx` | 公开分享 |
| `TrainingConsent` | `components/life/training-consent.tsx` | 训练授权与公开分享的分离说明 |
| `SettingsPanel` | `components/settings/settings-panel.tsx` | 账户层，已含 Privacy / Your data / Account |
| 设计 token | `app/globals.css` | 已与任务书目标色板一致（`#f7f4ee` / `#a66a45` / `#34332f` / `#82917a`），字体已用 `next/font` 真实加载 Fraunces + Inter |

---

## 6. 必须新增或修改的数据实体

> 原则：**只做加法**。不删列、不改语义、不重写 `apply_life_update` 的既有分支。

### 6.1 新增：`visual_generations`（Phase 3 核心）

逻辑实体「Visual Generation」。与 `pet_media` 物理分离，确保「AI 生成不混入真实 Life Memory」。

```
id                uuid pk
pet_id            uuid → pets(id) on delete cascade
owner_id          uuid → auth.users(id) on delete cascade
kind              text check (kind in ('living_portrait'))         -- 首期唯一取值
source_media_id   uuid → pet_media(id) on delete set null          -- 关联源照片
provider          text not null                                    -- 供应商
model             text not null
model_version     text
params            jsonb not null default '{}'                      -- 参数版本留痕
prompt_version    text
status            text check (status in ('queued','processing','succeeded','failed','canceled'))
idempotency_key   text                                             -- 防重复提交
external_job_id   text
output_path       text                                             -- 私有 bucket 路径
size_bytes        bigint check (size_bytes >= 0)                   -- 仅用于容量与成本报表
duration_seconds  numeric(4,1)
error_code        text
attempts          smallint not null default 0
cost_usd          numeric(12,6)
rating            smallint check (rating between 1 and 5)
started_at        timestamptz
completed_at      timestamptz
deleted_at        timestamptz                                      -- 软删除，用户可管理
created_at        timestamptz not null default now()
```

约束与索引：
- `unique (pet_id, idempotency_key) where idempotency_key is not null`
- `index (pet_id, status, created_at desc)`
- RLS：仅 `owner_id = auth.uid()` 可读写自己的记录；**不对匿名开放**（是否允许公开主页展示需产品决策，见 §12）。
- 存储路径：`pets/{petId}/generated/{generationId}.mp4`，与主人上传的 `pets/{petId}/{uuid}.{ext}` 前缀物理分离。
- 计数与留存（已确认）：**不并入 `pet_media` 的 12 条额度，各自独立计数**；**不设留存数量上限**，`size_bytes` / `cost_usd` 仅用于容量与成本报表。容量按「4 次/月 × 约 5MB」线性增长，无需额外闸门，但需在报表里可见。

### 6.2 修改：`life_events`

- 新增 `is_featured boolean not null default false`（Life Home 精选回忆，替代当前「取最近 6 条公开事件」）。
- 新增 `importance smallint`（可选，里程碑分级）。
- 新增索引 `(pet_id, is_featured, occurred_at desc) where is_featured`。
- 不新增 `milestones` 表：里程碑在本期是 `life_events` 的一个标记，避免记忆出现两套事实源。

### 6.3 修改：`life_inputs`

- 新增 `applied_selection jsonb`：记录每条条目的「确认 / 拒绝 / 跳过」与用户编辑后的值，满足「AI 提取可修改」与训练样本的 `owner_edited_output`。
- 启用已有的 `idempotency_key`（创建时由客户端传一次性 key），解决重复提交。
- 新增 `attachment_media_ids uuid[] not null default '{}'`：让一次输入与其附件形成显式关联（当前仅靠文本里的 `photoNotes` 兜底）。

### 6.4 修改：`pet_appearance` / `life_snapshots`

- 两者各新增 `source_input_id uuid → life_inputs(id) on delete set null`，补齐「每条记忆必须能追溯到原始输入」。
- `life_snapshots` 可另加 `trigger text`（`weight|identity|appearance|health_recovered|milestone`），替代当前把多个 kind 用 `+` 拼进 `reason` 的做法。

### 6.5 可选：`memory_links`（Phase 2 末或更后）

```
id, pet_id, from_kind/from_id, to_kind/to_id, relation text, created_at
```

仅当产品确认「记忆之间必须显式关联」时新增。当前 `apply_life_update` 已通过 `health_observation → condition_id` 与 `recovered → condition_id` 形成隐式关联，先复用、不建表可满足首期。

### 6.6 明确不新增

| 逻辑实体 | 处理方式 |
| --- | --- |
| Life / Life Memory / Life Attribute | 已分别由 `pets` / `life_events` / `state_records` 承载 |
| Life Version | `life_snapshots` 已满足 |
| Media Asset | `pet_media` 已满足（真实素材） |
| 生命阶段（Life Stage） | 由 `pet_identity.birthday / estimated_age_years` 派生，不落库，避免 AI 推断变成「事实」 |
| `ai_suggestions` | 当前零引用；Phase 1 决定「启用」还是「标记废弃」，不长期留空转表 |

---

## 7. API 与服务层调整建议

### 7.1 新增接口

| 接口 | 用途 | 复用 |
| --- | --- | --- |
| `GET /api/lives/[id]/studio/pending` | 刷新后恢复待确认预览（读 `life_inputs.ai_output` 且 `applied_at is null`） | 与 studio 同一权限与限流 |
| `PATCH /api/lives/[id]/memories/[memoryId]` | 单条记忆编辑 / 可见性切换 | 复用 `life_events` 与 RLS |
| `DELETE /api/lives/[id]/memories/[memoryId]` | 删除单条记忆（软删除或硬删需决策） | — |
| `GET /api/lives/[id]/evolution` | 聚合体重序列、外貌历次、行为/喜好变化、阶段 | 直接读 `state_records` / `pet_appearance` / `pet_preferences` / `life_events` |
| `POST /api/lives/[id]/portrait` | 创建生成任务（幂等、并发上限、成本上限） | 新增 `visual` 服务层 |
| `GET /api/lives/[id]/portrait` | 任务列表与状态 | 同上 |
| `POST /api/lives/[id]/portrait/[generationId]/retry` | 失败重试 | 同上 |
| `POST /api/lives/[id]/portrait/[generationId]/rating` | 用户评价 | 同上 |
| `DELETE /api/lives/[id]/portrait/[generationId]` | 删除生成资产（软删 + 对象清理） | 同上 |
| `POST /api/webhooks/visual-generation` | 供应商回调（签名校验；仅在真实供应商接入后开放） | — |

### 7.2 修改接口

| 接口 | 变更 |
| --- | --- |
| `POST /studio/confirm` | body 从 `items[]` 扩展为 `items[] + decisions[]`（`accept|reject|skip|edited`），写入 `applied_selection`；仍保持单事务与幂等 |
| `GET /memories` | 增加 `type`、`from`、`to`、`q`、`cursor`；返回体增加每条记录的 `sourceInputId` 与可选的 `eventId` |
| `GET /lives/[id]` | 增加 `portrait`（最新成功生成）、`recentMemories`（主人含私密）、`recentChanges`、`milestones` |
| 全部接口 | 错误响应补 `code` 字段（`NOT_FOUND` / `RATE_LIMITED` / `AI_UNAVAILABLE` / `INVALID_WEIGHT` …），`message` 保留供兜底 |

### 7.3 服务层重构建议（分步、可回退）

`life/updates.ts` 目前 893 行，同时承担解析、归一化、业务校验、事务写入、时间线、记忆检索。建议在 Phase 1 拆为：

| 新文件 | 职责 | 风险 |
| --- | --- | --- |
| `life/update-parse.ts` | `analyzeUpdateInput`、`normalizeAiItems` | 低（纯搬移） |
| `life/update-apply.ts` | `prepareUpdateItems`、`applyLifeUpdate` | 中（事务边界） |
| `life/timeline.ts` | `getLifeTimeline` | 低 |
| `life/memory-query.ts` | `answerMemoryQuery` | 低 |
| `visual/adapter.ts` | 供应商无关接口：`submit / poll / cancel` | 新增 |
| `visual/provider-*.ts` | 具体供应商实现（密钥只在服务端） | 新增，需真实供应商 |
| `visual/jobs.ts` | 任务状态机、幂等、配额（每生命每月 4 次 / 每日 2 次）与并发控制、成本记录 | 新增 |

**约束**：拆分必须与 `verify:m2` 全绿同时完成；任何一次提交后 `npm run verify:m2` 与 `verify:m3` 必须仍然全绿。

### 7.4 视觉生成适配器（供应商已确认，2026-12-16）

已确认供应商：**阿里云百炼 `wan2.6-i2v-flash`，新加坡（国际站）**。

| 项 | 取值 | 依据 |
| --- | --- | --- |
| 模型 | `wan2.6-i2v-flash` | Model Studio 模型列表 |
| 区域/端点 | 新加坡：`https://dashscope-intl.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis`（或 workspace 域名 `https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/...`） | 模型、端点、API Key 必须同区域，跨区域调用会失败 |
| 调用方式 | 异步：请求头 `X-DashScope-Async: enable` → 返回 `task_id` → 轮询 `GET /api/v1/tasks/{task_id}` | 官方 API 参考 |
| 输入 | `input.img_url`（URL 或 Base64）+ `input.prompt`（+ `negative_prompt`）；wan2.2 全系图片上限 10MB，2.5/2.6 为 20MB | 本项目上传上限 8MB，无需额外压缩 |
| 分辨率 | `parameters.resolution`：`720P` / `1080P`（**默认 1080P，必须显式写 720P**） | 官方 API 参考 |
| 时长 | `parameters.duration`：整数 **2–15 秒**，默认 5 | 已确认产品口径为固定 5 秒；3/4 秒技术上可行，成本按秒线性下降 |
| 音频 | 必须显式 `parameters.audio = false` 才是无声视频 | 无声档单价约为有声档的一半 |
| 画幅 | 跟随输入图片比例，无需传 ratio | 官方 API 参考 |
| 价格（新加坡，720P 无音轨） | ¥0.183481 / 秒 → 5 秒 ≈ **¥0.92** | 官方定价页 |
| 价格（新加坡，1080P 无音轨） | ¥0.275221 / 秒 → 5 秒 ≈ **¥1.38** | 官方定价页 |
| 限流 | 300 RPM | 官方限流页 |
| 失败计费 | 阿里云未承诺失败退款 → 失败重试视为额外成本 | 需在适配器内做重试上限 |

关键实现约束（写进 Phase 3 任务）：

1. **图片必须是供应商可取到的 URL 或 Base64**。当前照片在私有 Bucket，只有 1 小时签名 URL → 提交任务时必须用新鲜签名 URL，或直接传 Base64（≤8MB，可行且不受 URL 过期影响，推荐 Base64）。
2. **任务结果 URL 是临时的**，成功后必须立刻下载并写入我们自己的私有 Storage（`pets/{petId}/generated/...`），禁止把供应商 URL 存库。
3. **模型/端点/Key 必须同区域**，所以 `VISUAL_*` 环境变量要成组配置，不能只换 base URL。
4. 无水印参数需显式设置；本项目要求「明确标识 AI 生成」，因此**保留供应商水印**并在 UI 上再加一层文本标签。

建议环境变量（全部只在 `apps/api` 服务端）：

```
VISUAL_PROVIDER=aliyun
VISUAL_BASE_URL=https://dashscope-intl.aliyuncs.com
VISUAL_API_KEY=...            # DashScope International API Key
VISUAL_MODEL=wan2.6-i2v-flash
VISUAL_RESOLUTION=720P
VISUAL_DURATION_SECONDS=5
VISUAL_AUDIO=false
VISUAL_TIMEOUT_MS=300000
VISUAL_MAX_ATTEMPTS=2
```

---

## 8. 页面与导航调整建议

| 页面 | 动作 | 关键改动 |
| --- | --- | --- |
| `/life/[id]` | 重构为 Life Home | Hero 支持「静态照片 / 动态肖像」二选一（动态肖像带 AI-generated 标签）；新增 Recent memories（主人含私密）、Recent changes（体重/健康/喜好）、Milestones；快捷操作收敛为 Record / Upload / Portrait / Timeline 四个 |
| `/life/[id]/studio` | 交互框架重做（保留后端） | 常驻 Pet Context 区；待确认预览可恢复；逐条 accept/reject/skip；显示「what will be saved」摘要；失败态可重试且不丢原文 |
| `/life/[id]/memories` | 增强，建议更名 `/timeline` 并保留 308 重定向 | 类型筛选（All / Photos / Moments / Growth / Health / State changes）、时间区间、搜索、单条详情（含来源输入）、生成资产独立分组与标签 |
| `/life/[id]/evolution` | 新增 | 体重折线（真实数据点）、外貌历次对比、行为与喜好变化、生命阶段（派生）、历史快照；全部空态写 "Not recorded yet" |
| `/life/[id]/portrait` | 新增（或作为 Home 内嵌弹层） | 选源照片 → 触发生成 → 异步状态 → 预览 / 重试 / 评分 / 删除；明确 AI-generated |
| `/my-lives` | 增强 | 卡片增加「最近一条记忆」与「最近变化」，弱化等宽网格的后台感 |
| `/discover` | 增强（Phase 4） | Featured / Recently added / Dogs / Cats / Other 分组 |
| 导航 | 调整 | `SiteHeader` 补 My Lives / Discover 的登录态区分与 Studio 入口；`UserMenu` 收敛到 Settings |
| 状态四态 | 全局补齐 | 为 `/life/[id]`、`/life/[id]/memories`、`/life/[id]/studio` 增加 `loading.tsx`；新增路由级 `error.tsx`；统一 Toast |

---

## 9. 风险清单

### 9.1 技术风险

1. **视频供应商未定**：Phase 3 的全部实现依赖外部生成服务。没有供应商时只能交付接口、状态机与 UI 骨架，且必须显式禁用入口。禁止 Mock 冒充。
2. **`updates.ts` 单文件 893 行**：M4 要在同一文件里加「逐条决策 / 来源展示 / 里程碑」，不拆分会持续放大回归面。
3. **签名 URL 1 小时过期**：时间线与 Home 常驻页面在长时间浏览后会失效，需要在 Phase 2 处理刷新策略。
4. **每生命 12 条媒体上限**（媒体接口硬编码）：Living Portrait 输出若复用 `pet_media` 会挤占真实素材额度，因此必须独立表 → 也独立计数规则。
5. **AI 单次解析上限**：`normalizeAiItems` 上限 10 条、各分类 2–4 条。长日记会被截断，需要「一次输入 → 多轮确认」的产品兜底。
6. **没有单元测试**：现有保障是 `verify:m1..m3` 三个真实环境脚本（依赖真实 AI 与 Supabase）。M4 的新分支必须同步扩脚本，否则回归无防线。
7. **限流为进程内内存**：Vercel 多实例下不精确；生成类接口（成本敏感）不能只依赖它。

### 9.2 成本风险

1. 视频生成按秒计价，失败重试会重新计费 → 必须做「幂等 + 并发上限 + 每用户配额 + 失败不自动重试」。**已确认不设金额上限**，成本完全由配额约束（每生命每月 4 次 × 生命数），因此配额校验必须是服务端硬约束，且成本仍需逐条记录用于报表与异常发现。
2. 记忆查询每次最多两次模型调用（解析 + 回答）；Phase 2 的进化总结若每次进页面都调模型，成本会随访问量线性增长 → 建议聚合计算不入模型，只有「文字总结」按需触发并缓存。
3. `ai_call_logs` 已记录成本，但**没有视频任务维度的成本**；新增 `visual_generations.cost_usd` 后需要统一报表口径。

### 9.3 安全与隐私风险

1. **权限继承**：生成资产必须继承源照片的可见性与归属；源照片被删除或转私密时，生成资产要有明确联动策略（见 §12）。
2. **AI 生成混入真实记忆**：当前 `pet_media` 无「来源」列，一旦有人把生成文件写进 `pet_media`，事实层就被污染。必须用独立表 + 独立存储前缀，并在时间线渲染时强制标签。
3. **Webhook 伪造**：回调必须验签 + 校验 `external_job_id` 归属 + 幂等；不能只靠 URL 秘密。
4. **密钥边界**：供应商密钥只能进 Vercel `everpaw-api` 的服务端环境变量，禁止 `NEXT_PUBLIC_*`。
5. **删除策略**：当前删除宠物是「DB 级联 + 尽力清理 Storage」，对象清理失败不回滚。生成资产增多后，残留对象会放大 → 需要定期清理任务。
6. **错误信息**：接口目前会把 `error.message`（含数据库信息）透出，生成链路涉及外部供应商，需收敛为稳定 `code` + 安全文案。
7. **公开分享与训练授权**：两者在数据层已分离（`pets.visibility` vs `training_consents`），但 `/settings` 与 Life 页的文案未明确「公开 ≠ 授权训练」，需补文案而非新机制。

---

## 10. 数据迁移与回滚方案

### 10.1 迁移原则

- 全程**只增不删**：新增表、新增可空列、新增索引、新增策略。
- 每个 Phase 独立 migration 文件，命名沿用现有时间戳风格（`2026xxxx_everpaw_m4_phaseN.sql`）。
- 不重写 `apply_life_update` / `finalize_life` 的既有分支；如需扩展，新增 payload 字段并在函数内以 `coalesce`/`if present` 方式兼容旧调用。
- 所有新增列必须有默认值或可空，保证旧代码在迁移后仍可运行（灰度期）。

### 10.2 分阶段迁移

| Phase | 迁移内容 | 兼容性 |
| --- | --- | --- |
| 1 | `life_events.is_featured`、`life_inputs.applied_selection`、`life_inputs.attachment_media_ids`、`pet_appearance.source_input_id`、`life_snapshots.source_input_id`/`trigger` | 旧代码不读新列，完全兼容 |
| 2 | `life_events` featured 索引；`memory_links`（若确认要做） | 兼容 |
| 3 | `visual_generations` 表 + RLS + 索引；Storage 前缀约定（无需新 bucket） | 兼容；只在开启入口后生效 |
| 4 | 无结构变更（仅配置与文案） | — |

### 10.3 回滚

| 场景 | 回滚动作 |
| --- | --- |
| Phase 1/2 迁移出问题 | `drop index` → `alter table ... drop column`（新列未被旧代码依赖，删除无副作用） |
| Phase 3 迁移出问题 | `drop table visual_generations`（无其他表外键依赖）→ 清理 `pets/*/generated/*` 对象 |
| 应用层回滚 | 每个 Phase 单独发版；API 与 web 分别回滚到上一个 Vercel deployment |
| 数据回滚 | 不需要：没有任何列被重命名、改写或删除，历史数据保持原样 |

**不允许的回滚方式**：重跑 `finalize_life` / `apply_life_update` 来「修复」数据（会产生重复事件与快照）。

---

## 11. Phase 1–4 任务拆解与验收

> 工作量用相对规模表示（S ≈ 单文件级；M ≈ 跨 2–3 层；L ≈ 跨层 + 新实体），不换算成时间。

### Phase 1 — Life Home + Life Studio

| # | 任务 | 涉及对象 | 规模 |
| --- | --- | --- | --- |
| 1.1 | 迁移：`is_featured`、`applied_selection`、`attachment_media_ids`、两处 `source_input_id` | migration | M |
| 1.2 | 拆分 `life/updates.ts` 为 parse / apply / timeline / query | shared | M |
| 1.3 | `GET /studio/pending` + confirm 支持 `decisions[]` | api + shared | M |
| 1.4 | Studio 交互：逐条 accept/reject/skip、可恢复预览、保存摘要 | web | L |
| 1.5 | Life Home 重构：Hero（静态/动态二选一占位）、Recent memories（含私密）、Recent changes、Milestones、快捷操作 | web + api | L |
| 1.6 | 记忆单条编辑 / 可见性 / 删除接口与 UI | api + web | M |
| 1.7 | 扩展验收脚本 `verify:m4a` | scripts | M |

**验收标准**
- 新增一条含「体重 + 健康观察 + 生活事件」的输入：刷新页面后仍能看到同一份待确认预览，逐条拒绝其中一条后确认，数据库只写入被接受的两条。
- 未确认的输入在 `life_events` / `state_records` / `current_conditions` 中**零新增行**（用 SQL 断言计数）。
- 每条新记忆都能通过 `source_input_id` 找到对应 `life_inputs.raw_text`，且 UI 上可点到。
- 体重连续记录 3 次后，3 条 `state_records` 全部存在，当前值取最新。
- `verify:m1` / `verify:m2` / `verify:m3` 全绿。

**Phase 1 实施状态（2026-12-16）**

| # | 状态 | 落地方式 |
| --- | --- | --- |
| 1.1 | 以现有 schema 完成 | 数据库连接串为空、无 Management API token，无法执行 DDL。改用已有列承载：里程碑存 `life_events.data.featured`，确认结果存 `life_inputs.applied_at / applied_output`，外貌溯源仍走 `pet_appearance` 现有链路（Phase 2 需要索引时再补迁移） |
| 1.2 | 部分完成 | 新增 `life/studio.ts`（待确认预览与稍后再说）与 `life/memories.ts`（单条记忆），`updates.ts` 保持导出兼容，未做整文件搬迁以降低回归面 |
| 1.3 | 完成 | `GET /api/lives/[id]/studio/pending`；`POST /studio/confirm` 接受 `items` + `skippedItemIds` + `rejectedItemIds`，保留旧调用方式 |
| 1.4 | 完成 | 逐条 Accept / Keep for later / Don't save，刷新后自动恢复并显示原始文字，确认后显示写入 / 稍后 / 拒绝数量 |
| 1.5 | 完成 | Life Home：快捷操作、Recent memories（主人含私密）、Milestones、Recent changes、待确认输入提示；未接入生成肖像前不放置任何肖像占位 |
| 1.6 | 完成 | `PATCH/DELETE /api/lives/[id]/memories/[memoryId]`，UI 支持改文字入口、单独公开、标记里程碑、删除 |
| 1.7 | 完成 | `npm run verify:m4a`（29 项断言） |

验收结果（本地）：`verify:m1` 30 通过 / 2 跳过（未提供照片）、`verify:m2` 41 通过、`verify:m3` 31 通过、`verify:m4a` 29 通过；`npm run typecheck` 与 `npm run build` 均通过。
「稍后再说」的实现：把未决定的条目复制成一条新的 `life_inputs`（同一段 `raw_text`，`ai_output.carried_from` 指向原输入），因此可跨刷新、跨会话继续确认，且不新增表。

### Phase 2 — Life Timeline + Life Evolution

| # | 任务 | 涉及对象 | 规模 |
| --- | --- | --- | --- |
| 2.1 | `GET /memories` 支持 type / 时间区间 / 搜索 / 游标 | api + shared | M |
| 2.2 | 时间线 UI：筛选条、搜索、单条详情（含来源输入、生成资产分组） | web | L |
| 2.3 | `GET /evolution` 聚合（体重序列、外貌历次、行为/喜好变化、阶段派生） | api + shared | M |
| 2.4 | `/life/[id]/evolution` 页面 + 空态 "Not recorded yet" | web | L |
| 2.5 | 扩展验收脚本 `verify:m4b` | scripts | M |

**验收标准**
- 时间线可按类型筛选，筛选结果条数与 SQL 计数一致；访客看不到 private 条目。
- 体重曲线只绘制真实记录点，不插值、不补造；只有 1 条记录时显示单点 + 说明文案。
- 外貌、行为、喜好各自展示「最近一次变化」与历史列表，数据全部来自表内记录。
- 无任何数据的生命体：进化页每个区块都显示 "Not recorded yet"，且不出现任何编造数值。
- `verify:m1..m3` 全绿。

### Phase 3 — Living Portrait

| # | 任务 | 涉及对象 | 规模 |
| --- | --- | --- | --- |
| 3.0 | **供应商前置：已完成**（2026-12-16 确认阿里云 `wan2.6-i2v-flash` / 新加坡 / 720P / 无音轨 / 5 秒 / 每生命每月 4 次），见 §7.4 与 §12.1 | 决策 | 完成 |
| 3.1 | 迁移 `visual_generations` + RLS + 索引 | migration | M |
| 3.2 | `visual/adapter.ts` 接口 + 真实供应商实现 + 服务端密钥 | shared | L |
| 3.3 | 任务状态机（queued→processing→succeeded/failed）、幂等、并发/日配额、超时与重试上限 | shared + api | L |
| 3.4 | 接口：create / list / status / retry / rating / delete（含对象清理） | api | M |
| 3.5 | UI：选源照片 → 生成 → 状态 → 预览 / 评分 / 删除；Life Home 展示已保存肖像 | web | L |
| 3.6 | Webhook（验签 + 幂等）；未接入时不开放路由 | api | M |
| 3.7 | 扩展验收脚本 `verify:m4c` | scripts | M |

**验收标准**
- 同一张源照片重复提交只产生一个有效任务（幂等键生效）。
- 每个生命每月第 5 次、每日第 3 次提交在**服务端**被拒绝，返回明确的下次可用时间，前端无法绕过。
- 输出为 5 秒 / 720P / 无音轨；文件已从供应商临时 URL 下载到私有 Storage，库中只存自己的路径。
- 任务失败时：`visual_generations.status=failed`，源照片与既有记忆完全不受影响，可手动重试且重试次数受上限约束。
- 生成结果只出现在独立表与独立存储前缀；时间线与主页必须以 AI-generated 标签呈现，且**不能**被写进 `pet_media`。
- 删除生成资产后，DB 记录软删、Storage 对象移除、Home 不再展示。
- 源照片被删除/转私密后，其生成资产按 §12 确认的策略联动。
- 无真实供应商时：所有生成入口为明确的「暂不可用」，且不存在任何假结果。

### Phase 4 — Integration & Acceptance

| # | 任务 | 规模 |
| --- | --- | --- |
| 4.1 | 导航统一（SiteHeader / UserMenu）、移动端 375/390 验证 | M |
| 4.2 | 全站四态补齐（loading / empty / error / success）、统一 Toast、骨架屏 | M |
| 4.3 | 性能：图片尺寸、签名 URL 刷新、RSC 请求数收敛 | M |
| 4.4 | 安全复查：错误码化、生成链路权限继承、Webhook、密钥边界 | M |
| 4.5 | 30 天真实使用模拟端到端验收（Day 1/2/5/10/15/20/30） | L |
| 4.6 | 线上验收：typecheck + build + `verify:m1..m3` + 新脚本 | M |

**验收标准**
- 30 天脚本化旅程全部通过，且过程中所有数据可由真实表反查（无任何 fixture 灌入）。
- 线上 `verify:m1` / `m2` / `m3` + `m4a` / `m4b`（+ 供应商可用时 `m4c`）全绿。
- 移动端 375 / 390 宽度下：Hero、Studio 输入区、确认面板、时间线、进化图表无溢出与遮挡。
- 每个页面在断网 / 空数据 / 权限不足三种情况下都有明确状态，不出现白屏。
- 公开主页访客视角不泄露：体重历史、健康记录、原始输入、私密媒体、生成资产（若策略为不公开）。

---

## 12. 设计与产品决策

### 12.1 已确认（2026-12-16）

| # | 决策 | 结论 |
| --- | --- | --- |
| C1 | 视频生成供应商 | **阿里云百炼 `wan2.6-i2v-flash`，新加坡国际站**；不采用自建，也不采用 SiliconFlow MiniMax-H3（贵约 2.7 倍且强制带音轨） |
| C2 | 成本控制方式 | **不设金额上限，只限配额**：每个生命每月 4 次、每日 2 次；成本逐条记录用于报表，不做自动熔断 |
| C3 | 片段时长 | **固定 5 秒**（模型实际支持 2–15 秒；3/4 秒作为配置项保留，成本按秒线性下降） |
| C4 | 分辨率与音轨 | **720P + `audio=false`**（¥0.183481/秒，5 秒 ≈ ¥0.92）；1080P 为可选升级档 |
| C5 | 生成资产的媒体额度 | **独立计数，不占用「12 条真实素材」额度**；`visual_generations` 与 `pet_media` 互不计数 |
| C6 | 生成资产的留存上限 | **不限制留存数量**；配额（每生命每月 4 次）是唯一的增长闸门 |

C2 的推论：因为不设金额上限，配额就是唯一的成本闸门，必须满足三条 —— 服务端校验（不能只靠前端置灰）、按 `pet_id` 而非 `user_id` 计数（一个账户可能有多只宠物）、失败次数是否计入配额需明确（建议：供应商失败不计入，重试计入，防刷用"每日 2 次"兜底）。

C5/C6 的推论：肖像与真实素材在容量上完全解耦，界面也必须解耦——Life Home 用独立区块展示最新一张成功肖像（带 AI-generated 标签），不混入 `Photos & Videos` 网格；历史肖像在 Portrait 页管理，可逐条删除。因为不设留存上限，`/settings → Your data` 需要能看到生成资产的占用情况，删除入口不能藏在深层。

### 12.2 仍需确认

| # | 决策 | 选项 | 默认建议 |
| --- | --- | --- | --- |
| 1 | 源照片删除后生成资产如何处理 | 级联删除 / 保留并标记 / 转私密 | 转私密 + 标记 source missing，不静默删除用户的生成结果 |
| 2 | 生成肖像能否出现在公开主页 | 允许（带标签）/ 仅主人可见 | 默认仅主人可见，由主人显式公开（沿用现有 `visibility` 心智） |
| 3 | 单条记忆能否单独公开 | 支持 / 维持「整站可见性」 | 支持单条（`life_events` 已有 `visibility` 列，只缺接口与 UI） |
| 4 | 里程碑的定义方式 | 主人手动标记 / AI 建议后确认 | AI 建议 + 主人确认（符合硬约束 3、5） |
| 5 | 生命阶段是否落库 | 派生 / 存储并需确认 | 派生，不落库（避免 AI 推断变成事实） |
| 6 | 时间线路由是否从 `/memories` 改名 `/timeline` | 改名 + 重定向 / 保持 | 改名 + 308 重定向（对外链接少，改动窗口最好） |
| 7 | 是否本期做「记忆之间显式关联」 | 做 / 延后 | 延后；当前 condition 关联已覆盖主要场景 |
| 8 | `ai_suggestions` 空转表如何处理 | 启用 / 标记废弃 | 若 Phase 1 不做「上下文建议」则明确废弃，避免长期误导 |
| 9 | 单次输入解析上限（10 条 / 分类 2–4 条）是否放宽 | 放宽 / 保持 + 分批确认 | 保持上限 + 支持「分多次输入、逐批确认」 |
| 10 | 配额耗尽后的用户体验 | 直接拒绝 / 提示下次可用时间 / 付费解锁 | Phase 3 先做「拒绝 + 明确下次可用时间」，付费体系延后 |

---

## 13. 本次审计未覆盖 / 不确定项

1. **移动端真实视口**：未做 375/390 的浏览器验证，仅从代码看到 `sm:` / `lg:` 断点与 `lg:grid-cols-[1.4fr_0.6fr]` 回落。
2. **生产库实际行数**：未连生产 Supabase 统计，无法判断现有数据分布（影响进化页的首次加载策略）。
3. **`api-server.ts` 的服务端取数细节**：页面通过 `apiGet` 调 API，未逐行核对 Token 传递与缓存策略。
4. **视频供应商**：已完成调研并确认（见 §7.4、§12.1）；但接口连通性、真实出片质量与失败率需在 Phase 3 用真实 Key 做小批量验证，未验证前不写任何 Mock。
5. **`verify:m1/m2` 的完整断言清单**：本次只核对了 `verify:m3` 的断言结构与三个脚本的运行入口，未逐条列举全部断言。

---

## 14. 下一步

Phase 0 结束。供应商与预算已确认（§12.1 C1–C4），Phase 3 不再有硬前置。

进入 Phase 1 前建议先确认 §12.2 的第 1–5 项——其中「生成肖像是否占用 12 条媒体额度」与「单条记忆能否单独公开」直接决定 Phase 1 的接口与迁移内容；「源照片删除联动」与「肖像能否公开」影响 Phase 3 的删除与展示逻辑。