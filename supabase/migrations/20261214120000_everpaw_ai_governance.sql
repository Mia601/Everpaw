-- Everpaw · AI 治理与训练数据层
-- 1) ai_call_logs：每次模型调用的模型名/版本/耗时/token/成本
-- 2) training_consents：主人对「是否允许用于模型训练」的显式授权（可撤回）
-- 3) training_samples：原始输入 / AI 初始提取 / 主人修改 / 最终确认 四段分离
-- 4) training_dataset_v1：只导出已授权 + 已审核 + 已脱敏的样本
-- 所有表启用 RLS；写入一律由服务端 service_role 执行，主人只能读自己的数据。

begin;

-- ─────────────────────────────────────────────────────────────
-- ai_call_logs：模型调用日志（观测数据，不含原始文本）
-- ─────────────────────────────────────────────────────────────
create table if not exists public.ai_call_logs (
  id uuid primary key default gen_random_uuid(),
  task text not null,
  prompt_version text,
  provider text not null default 'unknown',
  model text not null,
  model_version text,
  status text not null default 'success' check (status in ('success', 'error')),
  error_code text,
  latency_ms integer check (latency_ms >= 0),
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  cost_usd numeric(12, 6) check (cost_usd >= 0),
  attempts smallint not null default 1 check (attempts >= 1),
  has_images boolean not null default false,
  image_count smallint not null default 0 check (image_count >= 0),
  request_hash text,
  user_id uuid references auth.users (id) on delete set null,
  pet_id uuid references public.pets (id) on delete set null,
  input_id uuid references public.life_inputs (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists ai_call_logs_created_idx on public.ai_call_logs (created_at desc);
create index if not exists ai_call_logs_model_idx on public.ai_call_logs (model, created_at desc);
create index if not exists ai_call_logs_task_idx on public.ai_call_logs (task, status, created_at desc);

alter table public.ai_call_logs enable row level security;

drop policy if exists ai_call_logs_owner_read on public.ai_call_logs;
create policy ai_call_logs_owner_read on public.ai_call_logs
  for select to authenticated
  using (user_id = (select auth.uid()));

-- 不提供任何 insert/update/delete 策略：只有 service_role 能写入。

-- ─────────────────────────────────────────────────────────────
-- training_consents：训练用途授权（追加式，撤回留痕）
-- ─────────────────────────────────────────────────────────────
create table if not exists public.training_consents (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  scope text not null default 'model_training'
    check (scope in ('model_training', 'evaluation')),
  granted boolean not null,
  policy_version text not null,
  policy_summary text,
  granted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists training_consents_pet_idx
  on public.training_consents (pet_id, scope, created_at desc);

-- 同一只宠物、同一用途，最多只能有一条「生效中」的授权
create unique index if not exists training_consents_active_idx
  on public.training_consents (pet_id, scope)
  where granted and revoked_at is null;

alter table public.training_consents enable row level security;

drop policy if exists training_consents_owner_read on public.training_consents;
create policy training_consents_owner_read on public.training_consents
  for select to authenticated
  using (owner_id = (select auth.uid()));

create or replace view public.active_training_consents
with (security_invoker = true) as
select distinct on (pet_id, scope)
  id, pet_id, owner_id, scope, policy_version, granted_at
from public.training_consents
where granted and revoked_at is null
order by pet_id, scope, granted_at desc nulls last;

-- ─────────────────────────────────────────────────────────────
-- training_samples：原始数据与训练数据分离
--   raw_input            主人原话（原始层，未经加工）
--   ai_initial_output    模型第一次的结构化结果
--   owner_edited_output  主人在界面上的修改
--   final_confirmed_output 主人最终确认的版本（唯一可作为监督信号）
-- ─────────────────────────────────────────────────────────────
create table if not exists public.training_samples (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  consent_id uuid references public.training_consents (id) on delete set null,
  input_id uuid references public.life_inputs (id) on delete set null,
  task text not null default 'creation_analysis',
  locale text not null default 'zh-CN',
  raw_input text not null,
  ai_initial_output jsonb,
  owner_edited_output jsonb,
  final_confirmed_output jsonb,
  vision_output jsonb,
  image_paths text[] not null default '{}',
  model text,
  model_version text,
  prompt_version text,
  consent_scope text not null default 'model_training'
    check (consent_scope in ('model_training', 'evaluation')),
  status text not null default 'pending_review'
    check (status in ('pending_review', 'approved', 'redacted', 'excluded')),
  pii_redacted boolean not null default false,
  redaction_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists training_samples_pet_idx
  on public.training_samples (pet_id, created_at desc);
create index if not exists training_samples_status_idx
  on public.training_samples (status, created_at desc);

alter table public.training_samples enable row level security;

drop policy if exists training_samples_owner_read on public.training_samples;
create policy training_samples_owner_read on public.training_samples
  for select to authenticated
  using (owner_id = (select auth.uid()));

-- 主人可以要求删除自己的样本（数据可撤回）
drop policy if exists training_samples_owner_delete on public.training_samples;
create policy training_samples_owner_delete on public.training_samples
  for delete to authenticated
  using (owner_id = (select auth.uid()));

drop trigger if exists training_samples_set_updated_at on public.training_samples;
create trigger training_samples_set_updated_at
  before update on public.training_samples
  for each row execute function public.set_updated_at();

-- ─────────────────────────────────────────────────────────────
-- 脱敏：邮箱 / 手机号 / 身份证号 / 银行卡号
-- ─────────────────────────────────────────────────────────────
create or replace function public.redact_personal_info(p_text text)
returns text
language sql
immutable
as $$
  select case
    when p_text is null then null
    else regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            p_text,
            '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}',
            '[email]',
            'g'
          ),
          '(?<!\d)1[3-9]\d{9}(?!\d)',
          '[phone]',
          'g'
        ),
        '(?<!\d)\d{17}[\dXx](?!\d)',
        '[id]',
        'g'
      ),
      '(?<!\d)\d{16,19}(?!\d)',
      '[card]',
      'g'
    )
  end;
$$;

-- 待审核队列：主人已授权、但还没人工看过
create or replace view public.training_samples_pending
with (security_invoker = true) as
select s.*
from public.training_samples s
join public.training_consents c on c.id = s.consent_id
where s.status = 'pending_review'
  and c.granted
  and c.revoked_at is null;

-- 训练数据集：唯一允许进入训练的出口
-- 条件：授权仍生效 + 审核通过 + 已脱敏；原始文本永远做一次脱敏后再导出
create or replace view public.training_dataset_v1
with (security_invoker = true) as
select
  s.id,
  s.task,
  s.locale,
  public.redact_personal_info(s.raw_input) as raw_input_redacted,
  s.ai_initial_output,
  s.owner_edited_output,
  s.final_confirmed_output,
  s.vision_output,
  s.image_paths,
  s.model,
  s.model_version,
  s.prompt_version,
  s.status,
  s.pii_redacted,
  s.created_at
from public.training_samples s
join public.training_consents c on c.id = s.consent_id
where s.status in ('approved', 'redacted')
  and c.granted
  and c.revoked_at is null
  and s.consent_scope = 'model_training';

revoke all on public.training_dataset_v1 from anon, authenticated;
revoke all on public.training_samples_pending from anon, authenticated;
grant select on public.training_dataset_v1 to service_role;
grant select on public.training_samples_pending to service_role;
grant select on public.active_training_consents to service_role;

comment on table public.training_samples is
  '训练候选样本：原始输入、AI 初始提取、主人修改、最终确认四段分离；只有 training_dataset_v1 视图可作为训练输入。';
comment on view public.training_dataset_v1 is
  '训练数据集 v1：已授权 + 已审核 + 脱敏；撤销授权后自动从该视图消失。';

commit;
