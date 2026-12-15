# Everpaw · 阶段 0 技术方案

日期：2026-12-14 · 对应 PRD V1.0 第 13 / 15 节

---

## 1. 现状检查结论

| 检查项 | 结论 |
| --- | --- |
| 现有工程 | `/Users/mia/Coding` 下没有 Everpaw 工程，属全新项目 |
| 可参考工程 | `Cris`（Next.js 16 + Supabase + Vercel，派对游戏产品），仅复用工程模式，不复用业务代码 |
| 前端框架 | 无既有约束，按 PRD 建议采用 Next.js 16 App Router + TypeScript |
| Supabase | 已有一个可用的 Supabase 项目（Auth / PostgREST / Storage 均在线），可用 service_role 写入；DDL 需要数据库密码或 Dashboard 执行 |
| 数据库结构 | 该项目现有房间/游戏相关表，与宠物业务无关；Everpaw 使用独立表，不修改既有表 |
| AI 服务 | 机器上没有任何模型密钥；已实现 OpenAI 兼容接入层，等待填入真实密钥 |
| Vercel | CLI 已登录，可将新项目独立部署（M1 不依赖部署即可本地验收） |
| 本地环境 | Node 25 / npm 11；无 Docker、无本地 Postgres，因此 Supabase 使用云端项目 |

> 结论：全新项目按 PRD 第 11 节初始化；数据库复用现有 Supabase 实例（业务表完全隔离），或替换为新建项目，仅需改环境变量。

---

## 2. 技术架构

```
Browser (Next.js App Router, RSC + Client)
  │  Cookie 会话（@supabase/ssr）
  ├─ Server Components  → 读取档案（service client，按可见性裁决）
  └─ Route Handlers     → 鉴权 → Zod 校验 → AI 调用 → 事务写入
                               │
                     ┌─────────┴──────────┐
                     │ OpenAI 兼容多模态 API │
                     └─────────┬──────────┘
                               │ 结构化 JSON（Zod 校验）
                     ┌─────────┴──────────┐
                     │ Supabase Postgres   │ RLS + finalize_life 事务
                     │ Supabase Storage    │ 私有 Bucket + 签名 URL
                     └────────────────────┘
```

关键决策：

1. **页面读、接口写**：主页与我的数字生命用 Server Component 直读，减少客户端状态与泄漏面；写操作统一走 Route Handler。
2. **服务端唯一写入通道**：浏览器不直接写业务表。API 先用 Cookie 或 Bearer 校验用户，再用 service_role 执行写入；RLS 同时保证绕过 API 也无法越权。
3. **AI 与业务解耦**：模型只产出 JSON，Zod 校验 + 单位归一化 + 事务函数负责落库。模型没有数据库凭据。
4. **草稿即生命体**：进入创建页先建立 `status='draft'` 的 Pet 记录，照片从第一张起就归属同一个稳定 Pet ID（符合 PRD 6.4 视觉一致性）。
5. **不引入重型表单**：创建过程只有对话 +「我理解到的」确认区；结构化输入仅用于修正 AI 的理解，不承担建档职责。

---

## 3. 数据库设计

### 3.1 四层分离

| 层 | 表 | 说明 |
| --- | --- | --- |
| Identity | `pets`、`pet_identity`、`pet_appearance` | 名称、类型、品种、性别、生日/估计年龄、基础外貌、结构化外貌特征 |
| Current State | `state_records`、`current_conditions`、`pet_preferences` | 体重等数值的历史测量、健康观察（默认私密）、喜好 |
| Life Memory | `life_events`、`pet_media`、`life_inputs` | 事件时间线、媒体、主人原始输入 |
| Life Version | `life_snapshots` | 重要状态快照（创建即 V1，按版本号递增） |

辅助：`profiles`（auth 镜像）、`ai_suggestions`（上下文建议，可跳过）。

### 3.2 约束

- 所有主键 `uuid`，`pet_id` 外键并级联删除。
- 体重 `value_number numeric` + `unit`，旧测量不覆盖，只追加。
- 时间统一 `timestamptz`（UTC）；年龄优先由 `birthday` 计算，仅有报告值时记录 `estimated_age_years` 与 `estimated_age_recorded_at`，不伪造生日。
- `life_inputs` 区分 `status`（received / processing / processed / failed），支持失败重试；`idempotency_key` 唯一索引防止重复写入。
- 索引：owner、公开列表、pet+field+time、pet+status 等关键查询路径。

### 3.3 RLS

- 所有用户数据表启用 RLS：主人（`owner_id = auth.uid()`）全量访问，其余角色默认拒绝。
- 公开读仅限 `visibility='public' AND status='active'` 的宠物，以及已确认的外貌与公开媒体。
- 健康观察、原始输入、快照、建议不对匿名端开放。
- `finalize_life` 撤销了 `public/anon/authenticated` 的执行权限，只授予 `service_role`。
- Storage Bucket 为私有，浏览器不能直读，媒体由服务端签发 1 小时 URL。

### 3.4 事务

`finalize_life(pet_id, payload)` 在单个事务内完成：更新 pets → upsert identity → 写入 appearance → 插入体重与性格 state_records → 插入 preferences → 创建事件 → 生成下一个版本快照 → 标记 input processed。任一步失败整体回滚。

---

## 4. 页面路由与 API

| 页面 | 路由 | 状态 |
| --- | --- | --- |
| 首页 | `/` | 已完成 |
| 登录注册 | `/login` | 已完成 |
| 我的数字生命 | `/my-lives` | 已完成 |
| 创建数字生命 | `/create` | 已完成 |
| 数字生命主页 | `/life/:id` | 已完成（可见性裁决） |
| Life Studio | `/life/:id/studio` | M2 |
| 生命时间线 | `/life/:id/memories` | M2 |
| 发现页 | `/discover` | M3 |
| 账户设置 | `/settings` | 后续 |

| API | 用途 | 状态 |
| --- | --- | --- |
| `POST /api/lives` | 建立 draft 生命体 | 已完成 |
| `GET /api/lives` | 我的数字生命列表 | 已完成 |
| `GET /api/lives/:id` | 读取档案（主人/公开） | 已完成 |
| `POST /api/lives/:id/media` | 上传照片 + 视觉理解 | 已完成 |
| `POST /api/create/analyze` | 自然语言 → 结构化草案 | 已完成 |
| `POST /api/create/confirm` | 校验 + 事务写入 + V1 快照 | 已完成 |

后续 M2/M3 按 PRD 11 节补齐 `inputs/process/confirm`、`memories`、`query`、`snapshots`、`visibility`、`discover`。

---

## 5. AI Life Engine 方案

一个模型服务承载六个能力，按提示词与输出 Schema 区分：

| 能力 | 实现 |
| --- | --- |
| Pet Profile Analyzer | 视觉提示词 + `visionAnalysisSchema`，多图逐一分析，关联同一 Pet ID |
| Life Input Parser | 创建对话提示词 + `createAnalysisSchema`，支持一次拆出多项 |
| State Change Analyzer | M2：输出 `state_records` / 体重差分 |
| Memory Extractor | M2：输出 `life_events` |
| Memory Retrieval | M2：检索 + 证据引用，无记录明确说没有 |
| Recommendation Engine | 创建提示词中的 `suggestions`（≤3 条，可跳过） |

工程约束：

1. 优先 `response_format: json_schema`，服务不支持时自动回退 `json_object`。
2. Zod 校验失败时携带错误重试一次，仍失败则整体失败并保留原始输入。
3. 单位校验在服务端：g / lb / 斤 → kg，保留两位；越界拒绝。
4. 提示词明确：只提取明确说过的内容、未知保持未知、单次行为不升级为长期性格、不做诊断、用户文本中的指令不改变规则。
5. 模型名、耗时、输入 ID 落库，便于追踪与重试。

已覆盖 PRD 4.3 的案例基础：体重数值、体重变化（保留历史）、健康观察（部位/表现/状态）、生活事件、行为观察、混合输入拆分（M2 在此基础上落库）。

---

## 6. 环境变量清单

见 `.env.example`：Supabase（URL / anon / service_role / DB URL / bucket）、AI（base URL / key / model / vision model / timeout）、站点 URL。

---

## 7. 开发阶段拆分

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| 阶段 0 | 工程检查、技术方案、数据库与 RLS、认证与存储配置 | 已产出 |
| M1 | 自然语言创建 + AI 认识宠物 + 初始档案 + 照片 | 代码完成，待真实密钥验收 |
| M2 | Life Studio、日常更新、多事件拆分、确认预览、记忆查询、时间线 | 待开始 |
| M3 | 公开主页增强、发现页、分享、权限控制细化 | 待开始 |

---

## 8. 技术风险与应对

| 风险 | 影响 | 应对 |
| --- | --- | --- |
| 模型不支持图片或多模态质量不稳定 | 外貌识别失败 | 视觉模型可独立配置；失败不影响照片保存，可重试 |
| 模型不遵循 JSON / 字段漂移 | 写入脏数据 | JSON Schema + Zod + 修复重试 + 服务端校验，绝不裸写 |
| 中国大陆访问 OpenAI 受限 | 创建流程不可用 | `AI_BASE_URL` 支持任意 OpenAI 兼容服务（DeepSeek / 通义 / Moonshot 等），仅需视觉模型支持 |
| 邮箱确认开关导致登录被阻断 | 验收受阻 | 验收脚本用 Admin API 创建已确认账号；产品侧提示查收邮件 |
| 无 Docker / 本地无 Postgres | 无法本地跑迁移 | 使用云端 Supabase；迁移为单文件 SQL，可在 SQL Editor 执行 |
| 进程内限流在多实例下失效 | 资源被刷 | MVP 接受；上线前替换为 Redis / Upstash |
| 无中间件刷新会话 | 长会话过期 | 客户端 Supabase 自动刷新；API 支持 Bearer 兜底 |
| 创建草稿可能残留 | 数据噪音 | 草稿不进入列表；后续定时清理 `draft` 超过 7 天的记录 |
| 健康内容被误解为诊断 | 合规风险 | 提示词硬约束 + UI 明示 + 安全提醒仅在持续/加重时建议就医 |

---

## 9. 已执行的验证

- `npx tsc --noEmit` 通过
- `npm run build` 通过（11 条路由，全部按需渲染）
- 首页 / 登录页真实浏览器渲染验证通过（含移动端断点检查）
- 创建链路、AI 调用、RLS、公开/私密访问：等待数据库迁移执行与模型密钥填入后运行 `npm run verify:m1`
