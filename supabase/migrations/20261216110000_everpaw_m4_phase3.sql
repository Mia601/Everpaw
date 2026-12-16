-- Lifemori · M4 Phase 3 — Living Portrait (visual generations)
-- 对应 m4-handoff §8 / m4-phase0-audit §6.1：AI 生成资产与真实 Life Memory 物理分离。
--
-- 只做加法：新建独立表 + 索引 + RLS；不重写任何既有函数，不改 pet_media。
-- 生成资产独立计数，不占用 pet_media 的 12 条额度；不设留存上限。
-- 重要：本文件在迁移通道打通后才执行。表不存在时所有 portrait 路由返回
-- VISUAL_UNAVAILABLE，前端入口显式禁用，绝不返回任何伪造结果。

begin;

create table if not exists public.visual_generations (
  id                uuid primary key default gen_random_uuid(),
  pet_id            uuid not null references public.pets(id) on delete cascade,
  owner_id          uuid not null references auth.users(id) on delete cascade,
  kind              text not null default 'living_portrait'
                      check (kind in ('living_portrait')),
  source_media_id   uuid references public.pet_media(id) on delete set null,
  provider          text not null,
  model             text not null,
  model_version     text,
  params            jsonb not null default '{}'::jsonb,
  prompt_version    text,
  status            text not null default 'queued'
                      check (status in ('queued', 'processing', 'succeeded', 'failed', 'canceled')),
  idempotency_key   text,
  external_job_id   text,
  output_path       text,
  size_bytes        bigint check (size_bytes is null or size_bytes >= 0),
  duration_seconds  numeric(4, 1),
  error_code        text,
  attempts          smallint not null default 0,
  cost_usd          numeric(12, 6),
  rating            smallint check (rating is null or (rating between 1 and 5)),
  started_at        timestamptz,
  completed_at      timestamptz,
  deleted_at        timestamptz,
  created_at        timestamptz not null default now(),
  -- 每次提交 / 重试刷新，作为配额计数的时间戳；失败行不计入，重试行重新落入当日窗口。
  quota_at          timestamptz not null default now()
);

-- 幂等：同一生命 + 同一幂等键只允许一个有效任务（含软删行，避免绕过配额）
create unique index if not exists visual_generations_pet_idem_key
  on public.visual_generations (pet_id, idempotency_key)
  where idempotency_key is not null;

-- 列表与配额统计：按生命 + 状态 + 时间倒序；配额只数未软删的行
create index if not exists visual_generations_pet_status_created
  on public.visual_generations (pet_id, status, created_at desc);

create index if not exists visual_generations_pet_created_live
  on public.visual_generations (pet_id, created_at desc)
  where deleted_at is null;

create index if not exists visual_generations_external_job
  on public.visual_generations (external_job_id)
  where external_job_id is not null;

-- RLS：仅主人可读写自己的生成记录；不对匿名开放。
-- 分享/公开主页是否展示生成资产属产品决策，默认不公开，保持 visitor 零可见。
alter table public.visual_generations enable row level security;

drop policy if exists "Owners manage their visual generations" on public.visual_generations;
create policy "Owners manage their visual generations"
  on public.visual_generations
  for all
  to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

commit;
