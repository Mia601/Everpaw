# Everpaw Global UX Audit Report

> Phase 0 · 只读审计。审计时间：2026-12-16。审计对象：M3 现有工程（`/Users/mia/Coding/Everpaw`）。
> 本报告只陈述事实与差距，不含实现改动。

## 0. 结论摘要

| 维度 | 结论 |
| --- | --- |
| 业务核心闭环 | **已跑通且真实验收通过**：自然语言创建 → AI 解析 → 主人确认 → 事务写入 → 时间线/查询 → 公开主页 |
| 功能完成度 | DONE 14 项、PARTIAL 9 项、MISSING 12 项、NEEDS_IMPROVEMENT 8 项（明细见 §3） |
| 最大差距 | 产品语言、认证方式、账户体系、Onboarding、视觉与素材，全部按中文产品形态实现，与 English-first 目标不符 |
| 不应重写 | 领域模型、RLS、AI 确认写入、媒体安全链路、API 边界 |
| 需要重做 | 首页、认证页、My Lives、Life Studio 的 UI/UX 与全部文案 |
| 明确缺失 | 注册独立页、忘记密码、OAuth、账户设置、数据导出、账户注销、Onboarding、英文输出 |

一句话判断：**后端与数据层是资产，前端体验层需要一次面向英文市场的重构。**

## 1. 技术架构

```
apps/web      Next.js 16 App Router + Tailwind v4   体验层（页面、登录态、调用 API）
apps/api      Next.js 16 Route Handlers              唯一后端，所有 /api/*
packages/shared  types / ai / life / supabase / training  领域逻辑与共享类型
supabase/migrations  15 张表 + RLS + apply_life_update 事务函数
scripts/verify-m1..m3.mjs  真实环境验收脚本
```

- npm workspaces；`apps/web`、`apps/api` 均 `output: "standalone"`，`transpilePackages: ["@everpaw/shared"]`。
- 鉴权边界：浏览器持有 Supabase 会话，调用 API 时带 `Authorization: Bearer <access token>`；API 不读 Cookie。
- 数据访问：页面读数据走 API；`apps/web` 仅用 Supabase 判断“当前访客是谁”。

## 2. 页面与路由清单

| 路由 | 登录 | 现状职责 | 目标形态（任务书） |
| --- | --- | --- | --- |
| `/` | 否 | 中文落地页：Hero、三原则、品牌引言、两个 CTA | 英文品牌与获客页，含真实摄影 Hero |
| `/discover` | 否 | 公开生命列表：搜索 + 物种筛选 + 游标加载更多 | Featured / Recently Added / Inspiring / Dogs / Cats / Other |
| `/login` | 否 | 登录与注册**同页切换**（`?mode=signup`），仅邮箱密码 | 独立 `/signup`，含 Google/Apple、忘记密码 |
| `/create` | 是 | 自然语言创建：对话 → AI 预览 → 确认建档 | 并入 Onboarding 首步 |
| `/my-lives` | 是 | 宠物卡片列表 + 空状态 + 创建入口 | 宠物生命入口，含欢迎区、最近记忆 |
| `/life/[id]` | 否（按可见性） | 生命主页：Hero、Moments、Current State、Appearance、Personality、Photos、Identity、分享、主人管理区 | 增加 Milestones、Featured Memories、Timeline |
| `/life/[id]/studio` | 是（仅主人） | Life Studio：自然语言更新 + 查询 | Pet Life Workspace，四能力可视化 |
| `/life/[id]/memories` | 否（按可见性） | 时间线 + 主人可见版本快照 | 年月浏览、类型筛选、搜索、编辑/删除 |
| `/signup` | — | **不存在** | 需新增 |
| `/forgot-password` | — | **不存在** | 需新增 |
| `/settings` | — | **不存在** | 需新增（Profile/Security/Preferences/Privacy/Data/Account） |

**路由级兜底缺失**：`apps/web/src/app` 下没有 `loading.tsx`、`error.tsx`、`not-found.tsx`。页面级加载态与异常兜底完全依赖各组件内部实现。

## 3. 功能完成度

### DONE（已实现且真实环境验收通过）

1. 自然语言创建与 AI 结构化提取（`/api/create/analyze` → `/api/create/confirm`）。
2. 多类型更新解析与拆分：体重、健康观察、恢复、行为、事件、偏好、外貌、身份（`/api/lives/:id/studio`）。
3. 用户确认后事务写入 `apply_life_update`，带 `input_id` 幂等（`applied_at`）。
4. 体重历史不覆盖，当前值取最新有效记录。
5. 健康观察“观察中 → 已恢复”，保留完整历史。
6. 生命时间线与生命版本快照（`life_snapshots`）。
7. 记忆查询（`/api/lives/:id/query`），答案带可核对 evidence，无记录时明确说未找到。
8. 照片/视频上传：文件头嗅探、大小与类型校验、私有 bucket、服务端签名 URL。
9. 图片视觉理解并写入 `alt_text` 与 `ai_analysis`；失败不影响上传。
10. 可见性控制：整站 public/private、单张媒体开关、封面指定。
11. 公开主页访客视图过滤（体重历史、健康、喜好、原始输入不外泄）。
12. Discover 公开列表（搜索、物种、游标分页）。
13. 删除数字生命：数据库级联 + Storage 对象清理。
14. AI 调用治理：`ai_call_logs` 记录模型、延迟、成本、请求哈希；训练授权与样本表已建。

### PARTIAL（有实现但缺完整能力）

| 项 | 现状 | 缺口 |
| --- | --- | --- |
| 认证 | 邮箱密码 + 注册内嵌 + 验证邮件提示 | 无独立注册页、无忘记密码、无 OAuth、无邮箱验证回跳处理 |
| Life Studio | Tell / Update / Remember 可用 | **Reflect（阶段性回顾）未实现**；无会话历史持久化 |
| 生命主页 | Hero/Moments/Current/Appearance/Personality/Photos/Identity/Share | 无 Milestones、Featured Memories、内嵌 Timeline |
| 时间线 | 列表 + 快照 | 无年月浏览、类型筛选、关键词搜索、编辑与删除 |
| Discover | 搜索 + 物种 + 分页 | 无 featured/recent/inspiring 分组，无卡片“最近记忆” |
| 媒体管理 | 逐张公开开关 + 封面 | 无上传进度条、无失败重试、无重排 |
| 隐私 | 宠物可见性、媒体可见性、健康默认私密 | 无账户级设置页、无记忆级权限入口 |
| 训练授权 | 授权开关可用 | 无数据导出/撤回记录的用户可见说明 |
| 状态反馈 | 组件内有 pending/error/notice | 无骨架屏、无路由级 error boundary、无统一 Toast |

### MISSING（代码中不存在）

1. 英文界面与英文文案（全站中文硬编码，无 i18n 层）。
2. AI 英文输出（提示词为中文，无语言参数）。
3. `/signup` 独立注册页、`/forgot-password`、`/settings`。
4. Google / Apple OAuth 登录。
5. 邮箱验证的回跳与状态页、密码重置邮件流程。
6. Onboarding 引导流程（注册后直接进 `/my-lives`）。
7. 账户级设置：Profile、Security、Preferences（单位/时区）、Data Export、Delete Account。
8. 记忆编辑与删除（事件、照片除外无编辑入口）。
9. 真实摄影素材（`apps/web/public` 目录不存在，首页无图片）。
10. Sitemap、robots.txt、结构化数据。
11. `ai_suggestions` 表已建但应用层未使用（空转）。
12. 全局错误上报 / 监控。

### NEEDS_IMPROVEMENT（存在但体验需重做）

1. 首页：三原则 + 引言卡片，无真实图片，信息结构与海外获客页不一致。
2. 登录页：中英混杂的结构（`Everpaw` 英文 + 中文正文），无品牌信任区（Terms/Privacy）。
3. My Lives：等宽卡片网格，偏后台列表，无“最近记忆”和时间感。
4. Life Studio：以对话流为主，AI 结果以预览块呈现，但缺少 Pet Context 常驻区与“保存了什么”的明确结论。
5. 生命主页：整体已是编辑式排版，但字段密度仍偏高，缺少故事性与里程碑。
6. 时间线：单一纵向列表，缺少筛选与时间索引。
7. 发现页：卡片样式与 My Lives 高度重复，缺少“故事发现”的策展感。
8. 视觉系统：暖色调方向正确，但字体为中文优先栈，色彩与任务书目标值有偏差（见 §6）。

## 4. 数据层

15 张表：`profiles`、`pets`、`pet_identity`、`pet_appearance`、`pet_media`、`life_inputs`、`life_events`、`state_records`、`current_conditions`、`pet_preferences`、`life_snapshots`、`ai_suggestions`、`ai_call_logs`、`training_consents`、`training_samples`。

- `pets`：`owner_id`、`visibility(private|public)`、`status(draft|active)`、`cover_media_id`、`summary`。
- `life_inputs`：原始输入 + AI 输出 + `applied_at`（幂等锚点）。
- `state_records`：`field` 维度（weight / personality_trait / …）、`value_number`、`is_valid`、`recorded_at`。
- RLS：所有业务表按 `pets.owner_id` 授权；匿名仅可读 public + active 的三类数据（公开事件、有效体重、性格、公开媒体）。
- `apply_life_update`：`security definer`，revoke 后仅 `service_role` 可执行；重要变更写快照。
- Storage：`pet-media` 私有 bucket，路径 `pets/{petId}/{uuid}.{ext}`，浏览器不可直读，签名 URL 有效期 1 小时。

结论：数据层满足“原始输入保留、AI 结果不直接落库、确认后事务写入、历史不覆盖”，**建议原样保留**。

## 5. API 层

13 个路由：`/api/lives`(GET/POST)、`/api/lives/:id`(GET/PATCH/DELETE)、`/api/lives/:id/media`(POST/PATCH)、`/api/lives/:id/cover`(POST)、`/api/lives/:id/studio`(POST)、`/api/lives/:id/studio/confirm`(POST)、`/api/lives/:id/memories`(GET)、`/api/lives/:id/query`(POST)、`/api/lives/:id/consent`(GET/PATCH)、`/api/create/analyze`(POST)、`/api/create/confirm`(POST)、`/api/discover`(GET)、`/api/ai/status`(GET)。

- 统一模式：zod 校验 → 登录校验 → 限流（内存计数，12–60 次/分钟）→ 归属校验（非主人一律 404）→ 业务 → `{ok, data|error}`。
- **错误响应只有中文 `message`，没有稳定 `code`** —— 英文站无法只靠前端本地化，必须补错误码。
- CORS 通过 `EVERPAW_ALLOWED_ORIGINS` 白名单控制。
- 限流是进程内内存实现，多实例下不精确（Vercel/Trae 多实例）。

## 6. 视觉与国际化现状

| 项 | 现状 | 目标 |
| --- | --- | --- |
| 背景 | `#f7f1e7` | `#F7F4EE` Warm Ivory |
| 强调色 | `#b05f39` | `#A66A45` Warm Terracotta |
| 正文色 | `#221c16` | `#34332F` Charcoal |
| 自然色 | `#68795a` | `#82917A` Sage Green |
| 标题字体 | `"Songti SC", "Noto Serif SC", Georgia` | Fraunces / Cormorant Garamond（需实际加载） |
| 正文字体 | `PingFang SC / Microsoft YaHei / Segoe UI` | Inter / Geist Sans |
| 字体加载方式 | CSS 字体栈，无 `next/font` | 需要自托管或 Google Fonts 实际加载 |
| 语言 | 全站中文硬编码，无字典 | English only，`en-US` |
| 日期/数字 | `Intl` 固定 `zh-CN` | 按 `en-US` 或用户时区 |
| 体重单位 | 存储与展示均为 kg | 存储统一 kg，展示支持 kg/lb |

## 7. 真实环境验收结果

| 验收 | 覆盖 | 结果 |
| --- | --- | --- |
| `verify:m1` | 创建、AI 提取、照片、公开/私密、RLS 拒写、删除 | 本地 30 通过 0 失败 2 跳过；线上同 |
| `verify:m2` | 体重、健康观察与恢复、事件、行为不升级性格、混合拆分、查询、时间线、版本 | 本地与线上均 41 通过 0 失败 |
| `verify:m3` | 发现页、公开主页精选回忆、媒体可见性、封面、权限 | 本地与线上均 31 通过 0 失败 |
| 国内链路 | Trae 前端 + 国内 API | M3 31/31、M2 41/41（真实 AI） |

结论：**M1–M3 的能力不是 Mock**，AI 与数据库均为真实调用。

## 8. 安全与权限审计

- 前端不暴露 `service_role`、`AI_API_KEY`（均只在服务端/部署环境）。
- 所有写操作经 API；RLS 兜底匿名写入。
- 媒体私有 + 签名 URL（1 小时），删除宠物时清理对象。
- 待改进：限流为进程内内存实现；无请求级审计日志；无 CSP/安全响应头配置。

## 9. 移动端现状

- 布局广泛使用 `sm:` / `lg:` 断点，`lg:grid-cols-[1.4fr_0.6fr]` 等双栏在移动端回落单栏。
- 未做系统化视口验证；Life Studio 输入区**未固定在底部**（任务书要求）。
- 未验证 375/390 宽度下的图片比例、弹窗、输入遮挡。

## 10. 本次建议修改范围

**保留不动**：`packages/shared` 领域逻辑、数据库迁移与 RLS、`apply_life_update`、API 路由与鉴权、媒体安全链路、验收脚本。

**必须修改**：

1. 语言层：全站文案英文化（文案抽离 + 英文文案），日期/数字/单位本地化。
2. 认证层：独立 `/signup`、`/forgot-password`、Google/Apple OAuth（先完成 Supabase 配置再开放入口）、错误文案英文化。
3. 账户层：`/settings`（Profile / Security / Preferences / Privacy / Data / Account）。
4. 引导层：注册后 Onboarding → 首次创建 → 进入 Life Studio。
5. 视觉层：设计 token 对齐目标色板、引入英文字体、真实摄影素材与图片规范。
6. 页面层：首页、My Lives、Life Studio、Life Profile、Memories、Discover 按优先级重构。
7. API 层：错误码化（英文站本地化的前提）；错误提示语言随请求。
8. AI 层：提示词支持输出语言 `en`，英文站 AI 输出英文。

**逐页处置建议**（对应任务书优先级）：

| 优先级 | 页面 | 处置 |
| --- | --- | --- |
| 1 | 注册登录 + Onboarding | 重做 + 新增 |
| 2 | My Lives | 重做 |
| 3 | Life Studio | 重做交互框架（保留后端） |
| 4 | Life Profile | 重构（保留数据） |
| 5 | Home | 重做 |
| 6 | Memories | 增强 |
| 7 | Discover | 增强 |
| 8 | Account & Privacy | 新增 |

## 11. 风险与依赖

1. **Google/Apple OAuth** 需要平台侧配置（Google Cloud Console、Apple Developer、Supabase Providers 与回调域名）；未配置前不得放置假按钮。
2. **英文字体**必须真实加载成功，部署后需核对渲染（不能只声明字体栈）。
3. **AI 英文输出**需要提示词改造，且要保证结构化字段与中文链路完全一致（否则会影响校验）。
4. **真实摄影素材**需要可商用来源；不得用 AI 生成图冒充用户照片。
5. **单位与时间**：体重支持 lb 需要展示层换算，不能改变存储。
6. **限流**在多实例下不准确，公开站点上线后建议换成共享存储限流。
7. **文档冲突**：`docs/dual-site-standard.md` 与本次“只做英文站、不做双站点兼容”的决策相反，需废弃或归档；`AGENTS.md` 中“国内 Trae 双端必须同步”的发布约定也需按新战略修订。

## 12. 未验证项

- 375 / 390 宽度的真机或 DevTools 视觉验证。
- 邮箱验证回跳、密码重置（功能不存在，无法验证）。
- OAuth 全流程（未配置）。
- 账户级数据导出与注销（未实现）。
- 英文内容下的 AI 输出质量（未改造）。

## 13. 下一步

Phase 0 结束，等待产品确认后再进入 Phase 1（信息架构、用户旅程、认证与 Onboarding、Life Studio 交互设计）。确认前不进行任何大规模重构。