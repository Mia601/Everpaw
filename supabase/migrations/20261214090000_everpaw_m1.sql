-- Everpaw · M1「让数字生命诞生」
-- 数据模型：Identity / Current State / Life Memory / Life Version 四层分离
-- 所有用户数据表启用 RLS；AI 与匿名端都不能直接写入，写入由服务端（service_role）执行。

begin;

create extension if not exists pgcrypto;

-- ─────────────────────────────────────────────────────────────
-- 通用：updated_at 自动维护
-- ─────────────────────────────────────────────────────────────
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- profiles：auth.users 的业务镜像
-- ─────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists profiles_self_all on public.profiles;
create policy profiles_self_all on public.profiles
  for all to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ─────────────────────────────────────────────────────────────
-- pets：每只数字生命一个稳定 Pet ID
-- ─────────────────────────────────────────────────────────────
create table if not exists public.pets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text,
  species text check (species in ('dog', 'cat', 'other')),
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  status text not null default 'draft' check (status in ('draft', 'active')),
  summary text,
  cover_media_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pets_owner_idx on public.pets (owner_id, created_at desc);
create index if not exists pets_public_idx on public.pets (visibility, status, updated_at desc);

alter table public.pets enable row level security;

drop policy if exists pets_owner_all on public.pets;
create policy pets_owner_all on public.pets
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists pets_public_read on public.pets;
create policy pets_public_read on public.pets
  for select to anon, authenticated
  using (visibility = 'public' and status = 'active');

drop trigger if exists pets_set_updated_at on public.pets;
create trigger pets_set_updated_at
  before update on public.pets
  for each row execute function public.set_updated_at();

-- ─────────────────────────────────────────────────────────────
-- pet_identity：生命身份（相对稳定）
-- ─────────────────────────────────────────────────────────────
create table if not exists public.pet_identity (
  pet_id uuid primary key references public.pets (id) on delete cascade,
  breed text,
  gender text not null default 'unknown' check (gender in ('male', 'female', 'unknown')),
  birthday date,
  estimated_age_years numeric(4, 1) check (estimated_age_years >= 0 and estimated_age_years <= 60),
  estimated_age_recorded_at timestamptz,
  base_appearance text,
  updated_at timestamptz not null default now()
);

alter table public.pet_identity enable row level security;

drop policy if exists pet_identity_owner_all on public.pet_identity;
create policy pet_identity_owner_all on public.pet_identity
  for all to authenticated
  using (exists (
    select 1 from public.pets p
    where p.id = pet_identity.pet_id and p.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.pets p
    where p.id = pet_identity.pet_id and p.owner_id = (select auth.uid())
  ));

drop policy if exists pet_identity_public_read on public.pet_identity;
create policy pet_identity_public_read on public.pet_identity
  for select to anon, authenticated
  using (exists (
    select 1 from public.pets p
    where p.id = pet_identity.pet_id and p.visibility = 'public' and p.status = 'active'
  ));

drop trigger if exists pet_identity_set_updated_at on public.pet_identity;
create trigger pet_identity_set_updated_at
  before update on public.pet_identity
  for each row execute function public.set_updated_at();

-- ─────────────────────────────────────────────────────────────
-- pet_appearance：外貌档案（AI 视觉结果必须确认）
-- ─────────────────────────────────────────────────────────────
create table if not exists public.pet_appearance (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  features jsonb not null default '{}'::jsonb,
  summary text,
  source text not null default 'owner_confirmed'
    check (source in ('owner_text', 'ai_vision', 'owner_confirmed')),
  confidence numeric(3, 2) check (confidence >= 0 and confidence <= 1),
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists pet_appearance_pet_idx on public.pet_appearance (pet_id, created_at desc);

alter table public.pet_appearance enable row level security;

drop policy if exists pet_appearance_owner_all on public.pet_appearance;
create policy pet_appearance_owner_all on public.pet_appearance
  for all to authenticated
  using (exists (
    select 1 from public.pets p
    where p.id = pet_appearance.pet_id and p.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.pets p
    where p.id = pet_appearance.pet_id and p.owner_id = (select auth.uid())
  ));

drop policy if exists pet_appearance_public_read on public.pet_appearance;
create policy pet_appearance_public_read on public.pet_appearance
  for select to anon, authenticated
  using (
    confirmed_at is not null
    and exists (
      select 1 from public.pets p
      where p.id = pet_appearance.pet_id and p.visibility = 'public' and p.status = 'active'
    )
  );

-- ─────────────────────────────────────────────────────────────
-- pet_media：照片 / 视频（私有 Bucket + 短时签名 URL）
-- ─────────────────────────────────────────────────────────────
create table if not exists public.pet_media (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  file_path text not null,
  media_type text not null default 'image' check (media_type in ('image', 'video')),
  mime_type text,
  size_bytes bigint check (size_bytes >= 0),
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  alt_text text,
  ai_analysis jsonb,
  created_at timestamptz not null default now()
);

create index if not exists pet_media_pet_idx on public.pet_media (pet_id, created_at desc);

alter table public.pets
  drop constraint if exists pets_cover_media_id_fkey;
alter table public.pets
  add constraint pets_cover_media_id_fkey
  foreign key (cover_media_id) references public.pet_media (id) on delete set null;

alter table public.pet_media enable row level security;

drop policy if exists pet_media_owner_all on public.pet_media;
create policy pet_media_owner_all on public.pet_media
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists pet_media_public_read on public.pet_media;
create policy pet_media_public_read on public.pet_media
  for select to anon, authenticated
  using (
    visibility = 'public'
    and exists (
      select 1 from public.pets p
      where p.id = pet_media.pet_id and p.visibility = 'public' and p.status = 'active'
    )
  );

-- ─────────────────────────────────────────────────────────────
-- life_inputs：用户原始输入（AI 处理状态与业务状态分离，可重试）
-- ─────────────────────────────────────────────────────────────
create table if not exists public.life_inputs (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  raw_text text not null,
  input_time timestamptz not null default now(),
  status text not null default 'received'
    check (status in ('received', 'processing', 'processed', 'failed')),
  ai_output jsonb,
  model text,
  error text,
  idempotency_key text,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists life_inputs_idempotency_idx
  on public.life_inputs (pet_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists life_inputs_pet_idx on public.life_inputs (pet_id, created_at desc);

alter table public.life_inputs enable row level security;

drop policy if exists life_inputs_owner_all on public.life_inputs;
create policy life_inputs_owner_all on public.life_inputs
  for all to authenticated
  using (exists (
    select 1 from public.pets p
    where p.id = life_inputs.pet_id and p.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.pets p
    where p.id = life_inputs.pet_id and p.owner_id = (select auth.uid())
  ));

-- ─────────────────────────────────────────────────────────────
-- life_events：生命记忆（发生过的事实，不随当前状态消失）
-- ─────────────────────────────────────────────────────────────
create table if not exists public.life_events (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  event_type text not null,
  description text not null,
  occurred_at timestamptz not null default now(),
  data jsonb not null default '{}'::jsonb,
  source_input_id uuid references public.life_inputs (id) on delete set null,
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  created_at timestamptz not null default now()
);

create index if not exists life_events_pet_time_idx on public.life_events (pet_id, occurred_at desc);

alter table public.life_events enable row level security;

drop policy if exists life_events_owner_all on public.life_events;
create policy life_events_owner_all on public.life_events
  for all to authenticated
  using (exists (
    select 1 from public.pets p
    where p.id = life_events.pet_id and p.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.pets p
    where p.id = life_events.pet_id and p.owner_id = (select auth.uid())
  ));

-- ─────────────────────────────────────────────────────────────
-- state_records：当前生命状态的历史测量记录（不覆盖旧值）
-- ─────────────────────────────────────────────────────────────
create table if not exists public.state_records (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  category text not null
    check (category in ('body', 'build', 'appearance', 'health', 'behavior', 'preference', 'emotion', 'other')),
  field text not null,
  value_number numeric,
  value_text text,
  unit text,
  source text not null default 'owner_reported'
    check (source in ('owner_reported', 'ai_inferred', 'owner_confirmed', 'system')),
  confidence numeric(3, 2) check (confidence >= 0 and confidence <= 1),
  confirmed boolean not null default false,
  is_valid boolean not null default true,
  raw_input text,
  recorded_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (value_number is not null or value_text is not null)
);

create index if not exists state_records_pet_field_idx
  on public.state_records (pet_id, category, field, recorded_at desc);

alter table public.state_records enable row level security;

drop policy if exists state_records_owner_all on public.state_records;
create policy state_records_owner_all on public.state_records
  for all to authenticated
  using (exists (
    select 1 from public.pets p
    where p.id = state_records.pet_id and p.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.pets p
    where p.id = state_records.pet_id and p.owner_id = (select auth.uid())
  ));

-- ─────────────────────────────────────────────────────────────
-- current_conditions：健康观察（默认私密，不做诊断）
-- ─────────────────────────────────────────────────────────────
create table if not exists public.current_conditions (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  condition text not null,
  body_part text,
  status text not null default 'observing' check (status in ('observing', 'resolved')),
  started_at timestamptz not null default now(),
  resolved_at timestamptz,
  note text,
  source_input_id uuid references public.life_inputs (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists current_conditions_pet_idx
  on public.current_conditions (pet_id, status, started_at desc);

alter table public.current_conditions enable row level security;

drop policy if exists current_conditions_owner_all on public.current_conditions;
create policy current_conditions_owner_all on public.current_conditions
  for all to authenticated
  using (exists (
    select 1 from public.pets p
    where p.id = current_conditions.pet_id and p.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.pets p
    where p.id = current_conditions.pet_id and p.owner_id = (select auth.uid())
  ));

-- ─────────────────────────────────────────────────────────────
-- pet_preferences：喜好
-- ─────────────────────────────────────────────────────────────
create table if not exists public.pet_preferences (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  category text not null default 'other'
    check (category in ('food', 'toy', 'activity', 'place', 'other')),
  description text not null,
  confidence numeric(3, 2) check (confidence >= 0 and confidence <= 1),
  source text not null default 'owner_reported'
    check (source in ('owner_reported', 'ai_inferred', 'owner_confirmed')),
  created_at timestamptz not null default now()
);

create index if not exists pet_preferences_pet_idx on public.pet_preferences (pet_id);

alter table public.pet_preferences enable row level security;

drop policy if exists pet_preferences_owner_all on public.pet_preferences;
create policy pet_preferences_owner_all on public.pet_preferences
  for all to authenticated
  using (exists (
    select 1 from public.pets p
    where p.id = pet_preferences.pet_id and p.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.pets p
    where p.id = pet_preferences.pet_id and p.owner_id = (select auth.uid())
  ));

-- ─────────────────────────────────────────────────────────────
-- life_snapshots：生命版本（状态快照）
-- ─────────────────────────────────────────────────────────────
create table if not exists public.life_snapshots (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  version integer not null check (version > 0),
  snapshot_data jsonb not null,
  reason text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (pet_id, version)
);

alter table public.life_snapshots enable row level security;

drop policy if exists life_snapshots_owner_all on public.life_snapshots;
create policy life_snapshots_owner_all on public.life_snapshots
  for all to authenticated
  using (exists (
    select 1 from public.pets p
    where p.id = life_snapshots.pet_id and p.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.pets p
    where p.id = life_snapshots.pet_id and p.owner_id = (select auth.uid())
  ));

-- ─────────────────────────────────────────────────────────────
-- ai_suggestions：上下文推荐建议（可跳过，不是问卷）
-- ─────────────────────────────────────────────────────────────
create table if not exists public.ai_suggestions (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets (id) on delete cascade,
  suggestion_type text not null default 'creation',
  content text not null,
  prompt text,
  status text not null default 'open' check (status in ('open', 'accepted', 'dismissed')),
  context jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ai_suggestions_pet_idx on public.ai_suggestions (pet_id, status, created_at desc);

alter table public.ai_suggestions enable row level security;

drop policy if exists ai_suggestions_owner_all on public.ai_suggestions;
create policy ai_suggestions_owner_all on public.ai_suggestions
  for all to authenticated
  using (exists (
    select 1 from public.pets p
    where p.id = ai_suggestions.pet_id and p.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.pets p
    where p.id = ai_suggestions.pet_id and p.owner_id = (select auth.uid())
  ));

drop trigger if exists ai_suggestions_set_updated_at on public.ai_suggestions;
create trigger ai_suggestions_set_updated_at
  before update on public.ai_suggestions
  for each row execute function public.set_updated_at();

-- ─────────────────────────────────────────────────────────────
-- 媒体 Bucket：私有，仅服务端签发短时 URL
-- ─────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pet-media', 'pet-media', false, 10485760,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 存储对象默认拒绝匿名/普通用户直读直写，全部经服务端鉴权后签发。

-- ─────────────────────────────────────────────────────────────
-- finalize_life：创建数字生命的事务入口（仅服务端可调用）
-- ─────────────────────────────────────────────────────────────
create or replace function public.finalize_life(p_pet_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_version integer;
  v_input_id uuid := nullif(p_payload->>'input_id', '')::uuid;
  v_identity jsonb := coalesce(p_payload->'identity', '{}'::jsonb);
  v_appearance jsonb := p_payload->'appearance';
  v_weight jsonb := p_payload->'weight';
  v_birthday date := nullif(v_identity->>'birthday', '')::date;
begin
  select owner_id into v_owner from public.pets where id = p_pet_id for update;
  if v_owner is null then
    raise exception 'pet_not_found';
  end if;

  if nullif(trim(p_payload->>'name'), '') is null then
    raise exception 'name_required';
  end if;
  if nullif(p_payload->>'species', '') is null then
    raise exception 'species_required';
  end if;

  update public.pets set
    name = nullif(trim(p_payload->>'name'), ''),
    species = p_payload->>'species',
    summary = nullif(p_payload->>'summary', ''),
    visibility = coalesce(nullif(p_payload->>'visibility', ''), 'private'),
    status = 'active',
    cover_media_id = nullif(p_payload->>'cover_media_id', '')::uuid,
    updated_at = now()
  where id = p_pet_id;

  insert into public.pet_identity (
    pet_id, breed, gender, birthday, estimated_age_years,
    estimated_age_recorded_at, base_appearance
  ) values (
    p_pet_id,
    nullif(v_identity->>'breed', ''),
    coalesce(nullif(v_identity->>'gender', ''), 'unknown'),
    v_birthday,
    (v_identity->>'estimated_age_years')::numeric,
    case when (v_identity->>'estimated_age_years') is null then null else now() end,
    nullif(v_identity->>'base_appearance', '')
  )
  on conflict (pet_id) do update set
    breed = excluded.breed,
    gender = excluded.gender,
    birthday = excluded.birthday,
    estimated_age_years = excluded.estimated_age_years,
    estimated_age_recorded_at = excluded.estimated_age_recorded_at,
    base_appearance = excluded.base_appearance,
    updated_at = now();

  if v_appearance is not null then
    insert into public.pet_appearance (pet_id, features, summary, source, confidence, confirmed_at)
    values (
      p_pet_id,
      coalesce(v_appearance->'features', '{}'::jsonb),
      nullif(v_appearance->>'summary', ''),
      'owner_confirmed',
      coalesce((v_appearance->>'confidence')::numeric, 0.80),
      now()
    );
  end if;

  if v_weight is not null and (v_weight->>'value') is not null then
    insert into public.state_records (
      pet_id, category, field, value_number, unit, source,
      confidence, confirmed, is_valid, raw_input, recorded_at
    ) values (
      p_pet_id, 'body', 'weight', (v_weight->>'value')::numeric,
      coalesce(nullif(v_weight->>'unit', ''), 'kg'), 'owner_reported',
      coalesce((v_weight->>'confidence')::numeric, 0.95), true, true,
      v_weight->>'raw_input', now()
    );
  end if;

  insert into public.pet_preferences (pet_id, category, description, confidence, source)
  select
    p_pet_id,
    case when pref->>'category' in ('food', 'toy', 'activity', 'place', 'other')
      then pref->>'category' else 'other' end,
    pref->>'description',
    coalesce((pref->>'confidence')::numeric, 0.80),
    'owner_confirmed'
  from jsonb_array_elements(coalesce(p_payload->'preferences', '[]'::jsonb)) as pref
  where nullif(trim(pref->>'description'), '') is not null;

  insert into public.state_records (
    pet_id, category, field, value_text, source, confidence,
    confirmed, is_valid, raw_input, recorded_at
  )
  select
    p_pet_id, 'behavior', 'personality_trait', trait->>'trait',
    'owner_confirmed', coalesce((trait->>'confidence')::numeric, 0.80),
    true, true, trait->>'evidence', now()
  from jsonb_array_elements(coalesce(p_payload->'personality', '[]'::jsonb)) as trait
  where nullif(trim(trait->>'trait'), '') is not null;

  insert into public.life_events (pet_id, event_type, description, occurred_at, data, visibility)
  values (
    p_pet_id,
    'life_created',
    '数字生命诞生：' || coalesce(p_payload->>'name', ''),
    now(),
    jsonb_build_object('source', 'creation'),
    'private'
  );

  select coalesce(max(version), 0) + 1 into v_version
  from public.life_snapshots where pet_id = p_pet_id;

  insert into public.life_snapshots (pet_id, version, snapshot_data, reason, created_by)
  values (
    p_pet_id, v_version,
    jsonb_build_object(
      'identity', v_identity,
      'appearance', v_appearance,
      'weight', v_weight,
      'preferences', coalesce(p_payload->'preferences', '[]'::jsonb),
      'personality', coalesce(p_payload->'personality', '[]'::jsonb),
      'summary', p_payload->>'summary'
    ),
    'initial_creation',
    v_owner
  );

  if v_input_id is not null then
    update public.life_inputs
      set status = 'processed', processed_at = now()
      where id = v_input_id and pet_id = p_pet_id;
  end if;

  return jsonb_build_object('id', p_pet_id, 'version', v_version);
end;
$$;

revoke all on function public.finalize_life(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.finalize_life(uuid, jsonb) to service_role;

commit;
