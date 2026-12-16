# Everpaw

**Every Paw Has a Story. / 每一只小生命，都有自己的故事。**

Everpaw 是一个用自然语言记录宠物生活、由 AI 理解并维护生命状态、形成可持续生长的数字生命档案的 Web 平台。主人负责生活，AI 负责记忆。

产品需求见 [PRD-Everpaw-MVP-V1.0.txt](./PRD-Everpaw-MVP-V1.0.txt)（已冻结）。

---

## M1 范围：让数字生命诞生

已实现：

- 邮箱注册 / 登录 / 退出（Supabase Auth，Cookie 会话）
- 自然语言创建：一段自由描述 → AI 提取身份、年龄、体重、性格、喜好
- 上下文补充建议（可点选、可「以后再说」，不是问卷）
- 多张照片上传（私有 Bucket、类型/大小校验、短时签名 URL）
- 视频基础支持（MP4 / MOV / WebM，≤50MB，不做视觉分析）
- AI 视觉理解：品种可能性、毛色、脸部/耳朵/眼睛、体型、独特标记
- 「我理解到的」档案预览，可修改后再确认
- 服务端 Schema 校验 + 单事务写入（`finalize_life` RPC）
- 初始生命版本 V1、创建事件、体重历史记录
- 数字生命主页（含私密/公开可见性切换）
- 删除数字生命（数据库级联 + 媒体对象清理）
- RLS 覆盖所有用户数据表，AI 与匿名端均不能直接写库

尚未开始（按 PRD 里程碑）：Life Studio 日常更新（M2）、时间线、记忆查询、发现页与分享（M3）。

---

## 技术栈

| 层级 | 选择 |
| --- | --- |
| 架构 | monorepo：`apps/web`（体验层）+ `apps/api`（唯一后端）+ `packages/shared`（共享领域代码） |
| 前端 | Next.js 16 App Router + TypeScript + Tailwind CSS v4 |
| 数据库 | Supabase PostgreSQL（RLS） |
| 认证 | Supabase Auth（邮箱密码）；前端持有会话，API 只认 Bearer token |
| 媒体 | Supabase Storage（私有 Bucket + 签名 URL） |
| AI | OpenAI 兼容多模态接口（服务端调用，真实模型，无 Mock） |
| 校验 | Zod（模型输出、请求体、单位与数值） |
| 部署 | Vercel（web / api 两个项目） |

---

## 前后端边界

- `apps/api` 是唯一持有 `SUPABASE_SERVICE_ROLE_KEY` 与 `AI_API_KEY` 的地方，所有 `/api/*` 都在这里。
- `apps/web` 只做体验：登录态、页面、交互；数据一律通过 HTTP 调 API，不直连数据库。
- 鉴权只认 `Authorization: Bearer <supabase access token>`，不读 Cookie，因此中文站、英文站以及未来的小程序可以共用同一个后端。
- 跨源请求由 `apps/api/src/proxy.ts` 按 `EVERPAW_ALLOWED_ORIGINS` 放行。

---

## 本地启动

```bash
npm install
cp .env.example .env.local              # 填入 Supabase 与 AI 配置
ln -s ../../.env.local apps/web/.env.local
ln -s ../../.env.local apps/api/.env.local

npm run dev:api   # 终端 1 → http://localhost:3001
npm run dev:web   # 终端 2 → http://localhost:3000
```

打开 http://localhost:3000 。

### 1. 执行数据库迁移

按文件名顺序执行 `supabase/migrations/` 下的全部迁移（含媒体 Bucket 的图片 + 视频配置）：

```bash
for f in supabase/migrations/*.sql; do psql "$SUPABASE_DB_URL" -f "$f"; done
```

迁移会创建：`profiles`、`pets`、`pet_identity`、`pet_appearance`、`pet_media`、`life_inputs`、`life_events`、`state_records`、`current_conditions`、`pet_preferences`、`life_snapshots`、`ai_suggestions`，以及全部 RLS 策略、索引、媒体 Bucket 和 `finalize_life` 事务函数。

### 2. 环境检查

```bash
npm run setup:supabase
```

检查表结构、创建并更新 `pet-media` 私有 Bucket（照片 + 视频的 MIME 与体积上限）、准备验收测试账号。

### 3. 运行 M1 验收

```bash
npm run verify:m1 -- /path/to/your-dog.jpg
```

使用真实账号、真实数据库、真实模型 API 走完整个创建链路，并校验 RLS、可见性切换、删除、公开/私密访问、历史版本与体重数值（共 33 项检查）。

---

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | web 调用的独立 API 地址；本地默认 `http://localhost:3001` |
| `EVERPAW_ALLOWED_ORIGINS` | API 的 CORS 白名单（逗号分隔），如 `https://everpaw.example.com` |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase 项目 URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 浏览器端匿名 Key |
| `SUPABASE_SERVICE_ROLE_KEY` | 仅服务端；绕过 RLS 执行鉴权后的写入 |
| `SUPABASE_DB_URL` | 仅用于执行迁移，运行时不读取 |
| `SUPABASE_MEDIA_BUCKET` | 默认 `pet-media` |
| `AI_BASE_URL` | OpenAI 兼容接口地址，默认百炼 `https://dashscope.aliyuncs.com/compatible-mode/v1` |
| `AI_API_KEY` | 模型密钥，仅服务端 |
| `AI_PROVIDER` | `dashscope` / `siliconflow` / `openrouter` / `openai` / `custom`，留空按 URL 推断 |
| `AI_MODEL_UNDERSTANDING` | 自然语言理解角色使用的模型，默认 `qwen3-vl-8b-instruct` |
| `AI_MODEL_VISION` | 照片理解角色使用的模型，默认 `qwen3-vl-8b-instruct` |
| `AI_MODEL` | 两个角色都未指定时的兜底模型 |
| `AI_CNY_PER_USD` | 成本换算汇率，默认 7.2 |
| `AI_TIMEOUT_MS` | 默认 60000 |

> 业务代码不写模型名：网关按角色解析模型，模型清单、许可证与价格集中在 `packages/shared/lib/ai/models.ts`。
> 照片理解需要多模态模型；若配置的模型不支持图片，照片仍会保存，视觉识别返回可重试的提示。
> 模型选型、成本与数据条款见 [docs/model-evaluation.md](docs/model-evaluation.md)。

---

## 项目结构

```
apps/
  web/                           # 体验层（中文站 / 英文站可各部署一份）
    src/app/
      page.tsx                   # 首页
      login/                     # 登录 / 注册
      my-lives/                  # 我的数字生命
      create/                    # 自然语言创建
      life/[id]/                 # 数字生命主页
    src/components/              # 创建空间、隐私与训练授权
    src/lib/api-client.ts        # 浏览器侧调用 API（自动带 Bearer）
    src/lib/api-server.ts        # 服务端组件调用 API（转发当前会话）
  api/                           # 唯一后端：所有 /api/*
    src/proxy.ts                 # CORS（按来源白名单放行）
    src/app/api/
      lives/                     # draft 创建、我的列表
      lives/[id]/                # 档案读取、可见性切换、删除
      lives/[id]/media/          # 照片/视频上传 + 视觉理解
      lives/[id]/consent/        # 训练数据授权
      create/analyze/            # 自然语言 → 结构化草案
      create/confirm/            # 校验 + 事务写入
      ai/status/                 # 模型与网关自检
packages/
  shared/                        # 领域共享：类型、校验、AI 网关、查询、Supabase 客户端
    types/life.ts
    lib/ai/                      # provider / prompts / schemas / analyze
    lib/life/                    # 访问控制、校验、查询
    lib/supabase/                # env / admin / Bearer 鉴权
supabase/migrations/             # 数据库迁移（含 RLS 与事务函数）
scripts/                         # 环境准备与 M1 验收脚本
docs/technical-plan.md           # 阶段 0 技术方案
```

---

## 安全与边界

- AI 只输出 JSON，服务端用 Zod 校验后才写库；模型无法直连数据库。
- `finalize_life` 为 `security definer` 函数，仅 `service_role` 可执行。
- 所有业务表启用 RLS；私有宠物对他人与匿名端均返回 404。
- 私有媒体只通过服务端签发的短时 URL 访问。
- 健康类输入只记录主人的观察，不诊断、不推断病因、不给用药建议。
- 原始输入先落库再调用模型；模型失败不丢内容，可重试。
