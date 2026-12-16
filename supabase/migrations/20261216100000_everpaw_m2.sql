-- Everpaw · M2「让生命继续生长」
-- 1) 溯源：状态记录 / 喜好 / AI 处理状态与业务保存状态分离
-- 2) 公开读策略：时间线只开放主人标记为公开的生活事件
-- 3) apply_life_update：主人确认后由服务端在单个事务内写入多类条目

begin;

-- ─────────────────────────────────────────────────────────────
-- 溯源与状态字段
-- ─────────────────────────────────────────────────────────────
alter table public.state_records
  add column if not exists source_input_id uuid references public.life_inputs (id) on delete set null;

create index if not exists state_records_source_input_idx
  on public.state_records (source_input_id)
  where source_input_id is not null;

-- 喜好是「当前状态」：新增时把同类别旧值置为 inactive，历史仍保留在表里
alter table public.pet_preferences
  add column if not exists source_input_id uuid references public.life_inputs (id) on delete set null;
alter table public.pet_preferences
  add column if not exists is_active boolean not null default true;
alter table public.pet_preferences
  add column if not exists updated_at timestamptz not null default now();

create index if not exists pet_preferences_active_idx
  on public.pet_preferences (pet_id, category)
  where is_active;

drop trigger if exists pet_preferences_set_updated_at on public.pet_preferences;
create trigger pet_preferences_set_updated_at
  before update on public.pet_preferences
  for each row execute function public.set_updated_at();

-- AI 处理状态（status）与业务保存状态（applied_at）分开：解析成功但主人没确认时仍可重试
alter table public.life_inputs
  add column if not exists applied_at timestamptz;
alter table public.life_inputs
  add column if not exists applied_output jsonb;

create index if not exists life_events_public_idx
  on public.life_events (pet_id, occurred_at desc)
  where visibility = 'public';

-- ─────────────────────────────────────────────────────────────
-- 公开读：只有主人主动公开的生活事件与体重/性格摘要可被匿名读取
-- 健康观察、原始输入、喜好、快照、建议始终不向匿名端开放。
-- ─────────────────────────────────────────────────────────────
drop policy if exists life_events_public_read on public.life_events;
create policy life_events_public_read on public.life_events
  for select to anon, authenticated
  using (
    visibility = 'public'
    and exists (
      select 1 from public.pets p
      where p.id = life_events.pet_id and p.visibility = 'public' and p.status = 'active'
    )
  );

drop policy if exists state_records_public_read on public.state_records;
create policy state_records_public_read on public.state_records
  for select to anon, authenticated
  using (
    field in ('weight', 'personality_trait')
    and is_valid
    and exists (
      select 1 from public.pets p
      where p.id = state_records.pet_id and p.visibility = 'public' and p.status = 'active'
    )
  );

-- ─────────────────────────────────────────────────────────────
-- apply_life_update：一次确认 = 一个事务
--   p_payload:
--   {
--     "input_id": uuid|null,
--     "identity": { name?, species?, breed?, gender?, birthday?, estimated_age_years?, base_appearance? },
--     "weights": [{ value, raw_input, confidence }],          -- 已归一化为 kg
--     "behaviors": [{ description, confidence }],
--     "appearance": { summary, features, confidence } | null,
--     "conditions": [{ condition, body_part, note, description }],
--     "condition_resolutions": [{ condition_id, note }],
--     "preferences": [{ category, description, confidence }],
--     "events": [{ event_type, description, occurred_at, visibility, data }],
--     "create_snapshot": boolean,
--     "snapshot_reason": text
--   }
-- ─────────────────────────────────────────────────────────────
create or replace function public.apply_life_update(p_pet_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_pet_name text;
  v_pet_species text;
  v_identity_before jsonb;
  v_identity_after jsonb;
  v_identity jsonb := coalesce(p_payload->'identity', '{}'::jsonb);
  v_event_id uuid;
  v_condition_id uuid;
  v_resolved_id uuid;
  v_event_ids uuid[] := '{}';
  v_condition_ids uuid[] := '{}';
  v_resolved_ids uuid[] := '{}';
  v_version integer := null;
  v_input_id uuid := nullif(p_payload->>'input_id', '')::uuid;
  v_item jsonb;
begin
  select owner_id, name, species into v_owner, v_pet_name, v_pet_species
  from public.pets where id = p_pet_id for update;

  if v_owner is null then
    raise exception 'pet_not_found';
  end if;

  select to_jsonb(i) into v_identity_before
  from public.pet_identity i where i.pet_id = p_pet_id;

  -- 1. 身份：只更新主人明确修正的字段，旧值留在 identity_updated 事件里
  if v_identity <> '{}'::jsonb then
    update public.pets set
      name = coalesce(nullif(trim(v_identity->>'name'), ''), name),
      species = coalesce(nullif(v_identity->>'species', ''), species),
      updated_at = now()
    where id = p_pet_id;

    insert into public.pet_identity (
      pet_id, breed, gender, birthday, estimated_age_years,
      estimated_age_recorded_at, base_appearance
    ) values (
      p_pet_id,
      nullif(v_identity->>'breed', ''),
      coalesce(nullif(v_identity->>'gender', ''), 'unknown'),
      nullif(v_identity->>'birthday', '')::date,
      nullif(v_identity->>'estimated_age_years', '')::numeric,
      case when nullif(v_identity->>'estimated_age_years', '') is null then null else now() end,
      nullif(v_identity->>'base_appearance', '')
    )
    on conflict (pet_id) do update set
      breed = coalesce(excluded.breed, pet_identity.breed),
      gender = case when excluded.gender = 'unknown' then pet_identity.gender else excluded.gender end,
      birthday = coalesce(excluded.birthday, pet_identity.birthday),
      estimated_age_years = coalesce(excluded.estimated_age_years, pet_identity.estimated_age_years),
      estimated_age_recorded_at = case
        when excluded.estimated_age_years is null then pet_identity.estimated_age_recorded_at
        else now()
      end,
      base_appearance = coalesce(excluded.base_appearance, pet_identity.base_appearance),
      updated_at = now();

    select to_jsonb(i) into v_identity_after
    from public.pet_identity i where i.pet_id = p_pet_id;

    if v_identity_before is distinct from v_identity_after then
      insert into public.life_events (
        pet_id, event_type, description, occurred_at, data, source_input_id, visibility
      ) values (
        p_pet_id, 'identity_updated', '档案修正', now(),
        jsonb_build_object('before', v_identity_before, 'after', v_identity_after),
        v_input_id, 'private'
      ) returning id into v_event_id;
      v_event_ids := array_append(v_event_ids, v_event_id);
    end if;
  end if;

  -- 2. 体重：追加测量记录，永不覆盖历史
  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'weights', '[]'::jsonb)) loop
    if nullif(v_item->>'value', '') is not null then
      insert into public.state_records (
        pet_id, category, field, value_number, unit, source,
        confidence, confirmed, is_valid, raw_input, source_input_id, recorded_at
      ) values (
        p_pet_id, 'body', 'weight', (v_item->>'value')::numeric, 'kg', 'owner_reported',
        coalesce((v_item->>'confidence')::numeric, 0.9), true, true,
        nullif(v_item->>'raw_input', ''), v_input_id, now()
      );
    end if;
  end loop;

  -- 3. 行为观察：单次行为只作为观察记录，不升级为长期性格
  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'behaviors', '[]'::jsonb)) loop
    if nullif(trim(v_item->>'description'), '') is not null then
      insert into public.state_records (
        pet_id, category, field, value_text, source,
        confidence, confirmed, is_valid, raw_input, source_input_id, recorded_at
      ) values (
        p_pet_id, 'behavior', 'behavior_observation', trim(v_item->>'description'), 'owner_confirmed',
        coalesce((v_item->>'confidence')::numeric, 0.7), true, true,
        nullif(v_item->>'raw_input', ''), v_input_id, now()
      );
    end if;
  end loop;

  -- 4. 外貌：主人确认后写一条新的外貌档案
  if p_payload ? 'appearance' and jsonb_typeof(p_payload->'appearance') = 'object' then
    insert into public.pet_appearance (
      pet_id, features, summary, source, confidence, confirmed_at
    ) values (
      p_pet_id,
      coalesce(p_payload->'appearance'->'features', '{}'::jsonb),
      nullif(p_payload->'appearance'->>'summary', ''),
      'owner_confirmed',
      coalesce((p_payload->'appearance'->>'confidence')::numeric, 0.8),
      now()
    );
  end if;

  -- 5. 健康观察：建立当前状态 + 一条时间线事件
  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'conditions', '[]'::jsonb)) loop
    insert into public.current_conditions (
      pet_id, condition, body_part, status, started_at, note, source_input_id
    ) values (
      p_pet_id,
      v_item->>'condition',
      nullif(v_item->>'body_part', ''),
      'observing',
      now(),
      nullif(v_item->>'note', ''),
      v_input_id
    ) returning id into v_condition_id;

    v_condition_ids := array_append(v_condition_ids, v_condition_id);

    insert into public.life_events (
      pet_id, event_type, description, occurred_at, data, source_input_id, visibility
    ) values (
      p_pet_id,
      'health_observation',
      coalesce(nullif(v_item->>'description', ''), v_item->>'condition'),
      now(),
      jsonb_build_object(
        'condition_id', v_condition_id,
        'body_part', v_item->>'body_part',
        'status', 'observing'
      ),
      v_input_id,
      'private'
    ) returning id into v_event_id;
    v_event_ids := array_append(v_event_ids, v_event_id);
  end loop;

  -- 6. 恢复：只允许关闭本宠物仍在观察的记录
  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'condition_resolutions', '[]'::jsonb)) loop
    v_resolved_id := null;

    update public.current_conditions
      set status = 'resolved',
          resolved_at = now(),
          note = case
            when nullif(v_item->>'note', '') is null then note
            when note is null then v_item->>'note'
            else note || ' / ' || (v_item->>'note')
          end
      where id = nullif(v_item->>'condition_id', '')::uuid
        and pet_id = p_pet_id
        and status = 'observing'
      returning id into v_resolved_id;

    if v_resolved_id is null then
      raise exception 'condition_not_found';
    end if;

    v_resolved_ids := array_append(v_resolved_ids, v_resolved_id);

    insert into public.life_events (
      pet_id, event_type, description, occurred_at, data, source_input_id, visibility
    ) values (
      p_pet_id,
      'health_recovered',
      coalesce(nullif(v_item->>'description', ''), '健康观察已恢复'),
      now(),
      jsonb_build_object('condition_id', v_resolved_id),
      v_input_id,
      'private'
    ) returning id into v_event_id;
    v_event_ids := array_append(v_event_ids, v_event_id);
  end loop;

  -- 7. 喜好：同一类别只保留一条 active，旧值仍留在历史里
  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'preferences', '[]'::jsonb)) loop
    if nullif(trim(v_item->>'description'), '') is not null then
      update public.pet_preferences
        set is_active = false, updated_at = now()
        where pet_id = p_pet_id
          and category = v_item->>'category'
          and is_active;

      insert into public.pet_preferences (
        pet_id, category, description, confidence, source, source_input_id, is_active
      ) values (
        p_pet_id,
        v_item->>'category',
        trim(v_item->>'description'),
        coalesce((v_item->>'confidence')::numeric, 0.8),
        'owner_confirmed',
        v_input_id,
        true
      );
    end if;
  end loop;

  -- 8. 生活事件
  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'events', '[]'::jsonb)) loop
    if nullif(trim(v_item->>'description'), '') is not null then
      insert into public.life_events (
        pet_id, event_type, description, occurred_at, data, source_input_id, visibility
      ) values (
        p_pet_id,
        coalesce(nullif(v_item->>'event_type', ''), 'life_event'),
        trim(v_item->>'description'),
        coalesce(nullif(v_item->>'occurred_at', '')::timestamptz, now()),
        coalesce(v_item->'data', '{}'::jsonb),
        v_input_id,
        case when v_item->>'visibility' in ('private', 'public')
          then v_item->>'visibility' else 'private' end
      ) returning id into v_event_id;
      v_event_ids := array_append(v_event_ids, v_event_id);
    end if;
  end loop;

  -- 9. 重要变更才生成版本快照
  if coalesce((p_payload->>'create_snapshot')::boolean, false) then
    select coalesce(max(version), 0) + 1 into v_version
    from public.life_snapshots where pet_id = p_pet_id;

    insert into public.life_snapshots (pet_id, version, snapshot_data, reason, created_by)
    values (
      p_pet_id,
      v_version,
      jsonb_build_object(
        'identity', (select to_jsonb(i) from public.pet_identity i where i.pet_id = p_pet_id),
        'weight', (
          select to_jsonb(w) from (
            select value_number, unit, recorded_at
            from public.state_records
            where pet_id = p_pet_id and field = 'weight' and is_valid
            order by recorded_at desc limit 1
          ) w
        ),
        'appearance', (
          select to_jsonb(a) from public.pet_appearance a
          where a.pet_id = p_pet_id order by created_at desc limit 1
        ),
        'preferences', (
          select coalesce(jsonb_agg(jsonb_build_object('category', category, 'description', description)), '[]'::jsonb)
          from public.pet_preferences
          where pet_id = p_pet_id and is_active
        ),
        'conditions', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'condition', condition, 'body_part', body_part, 'status', status, 'started_at', started_at
          )), '[]'::jsonb)
          from public.current_conditions
          where pet_id = p_pet_id and status = 'observing'
        )
      ),
      coalesce(nullif(p_payload->>'snapshot_reason', ''), 'life_update'),
      v_owner
    );
  end if;

  update public.pets set updated_at = now() where id = p_pet_id;

  if v_input_id is not null then
    update public.life_inputs set
      status = 'processed',
      processed_at = coalesce(processed_at, now()),
      applied_at = now(),
      applied_output = p_payload
    where id = v_input_id and pet_id = p_pet_id;
  end if;

  return jsonb_build_object(
    'version', v_version,
    'event_ids', to_jsonb(v_event_ids),
    'condition_ids', to_jsonb(v_condition_ids),
    'resolved_condition_ids', to_jsonb(v_resolved_ids)
  );
end;
$$;

revoke all on function public.apply_life_update(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_life_update(uuid, jsonb) to service_role;

commit;