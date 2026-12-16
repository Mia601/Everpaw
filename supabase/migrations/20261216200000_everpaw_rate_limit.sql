-- Lifemori · 共享限流（fixed-window counter）
-- 背景：apps/api 在 Vercel 多实例部署下，进程内 Map 计数不精确；把限流计数
-- 收敛到 Supabase Postgres，所有实例共享同一组桶。
--
-- 只做加法：新建表 + 函数；不改动任何既有业务表。
-- 应用侧（packages/shared/lib/rate-limit.ts）优先调用 consume_rate_limit，
-- 未执行本迁移或调用出错时自动降级为进程内内存限流，不影响接口可用性。
-- 重要：本文件在迁移通道打通后才执行。

begin;

create table if not exists public.rate_limit_buckets (
  key           text primary key,
  window_start  timestamptz not null,
  count         integer not null check (count >= 0),
  updated_at    timestamptz not null default now()
);

comment on table public.rate_limit_buckets is
  'Fixed-window rate limit buckets shared across API instances. Service-role only.';

-- 仅 service_role 访问：RLS 打开且不建任何 policy，并撤销 anon/authenticated 权限。
alter table public.rate_limit_buckets enable row level security;
revoke all on table public.rate_limit_buckets from public, anon, authenticated;

-- consume_rate_limit：原子地占用一次配额。
-- on conflict do update 会对同一 key 加行锁，并发请求因此串行判定，不会超发。
-- 返回 { allowed, remaining, retry_after_ms, window_start, count }。
create or replace function public.consume_rate_limit(
  p_key text,
  p_limit integer,
  p_window_ms bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_window interval;
  v_window_start timestamptz;
  v_count integer;
  v_retry_ms bigint;
begin
  if p_key is null or length(trim(p_key)) = 0 then
    raise exception 'invalid_rate_limit_key';
  end if;
  if p_limit is null or p_limit <= 0 or p_window_ms is null or p_window_ms <= 0 then
    raise exception 'invalid_rate_limit_params';
  end if;

  v_window := make_interval(secs => p_window_ms::double precision / 1000.0);

  insert into public.rate_limit_buckets (key, window_start, count, updated_at)
  values (p_key, v_now, 1, v_now)
  on conflict (key) do update set
    window_start = case
      when public.rate_limit_buckets.window_start + v_window <= v_now then v_now
      else public.rate_limit_buckets.window_start
    end,
    count = case
      when public.rate_limit_buckets.window_start + v_window <= v_now then 1
      else public.rate_limit_buckets.count + 1
    end,
    updated_at = v_now
  returning window_start, count into v_window_start, v_count;

  if v_count > p_limit then
    v_retry_ms := greatest(
      0,
      ceil(extract(epoch from (v_window_start + v_window - v_now)) * 1000)
    )::bigint;

    return jsonb_build_object(
      'allowed', false,
      'remaining', 0,
      'retry_after_ms', v_retry_ms,
      'window_start', v_window_start,
      'count', v_count
    );
  end if;

  -- 低频清理：一天前的旧桶没有意义，偶尔顺手删掉，避免表无限增长。
  if v_count = 1 and random() < 0.01 then
    delete from public.rate_limit_buckets
    where updated_at < v_now - interval '1 day';
  end if;

  return jsonb_build_object(
    'allowed', true,
    'remaining', greatest(0, p_limit - v_count),
    'window_start', v_window_start,
    'count', v_count
  );
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, bigint) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, bigint) to service_role;

-- 让 PostgREST 立刻识别新函数（Supabase 上 RPC 依赖 schema cache）
notify pgrst, 'reload schema';

commit;
