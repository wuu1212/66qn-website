-- ============================================================
-- 2026-12-31 · 游玩时长统计（Fabric 服务端模组 → 官网）
--
-- 结构：
--   playtime_sessions  每次「进服 → 退服」的会话明细，session_id 为模组生成的幂等键
--   playtime_daily     按 Asia/Shanghai 自然日汇总，供热力图与 2027 年度总结直接读取
--
-- 接口：
--   report_playtime(p_uid, p_username, p_session_id, p_seconds, p_joined_at, p_left_at)
--     —— 模组调用（anon 可执行）。用开放平台 UID 鉴权，规则与 open_api 一致：
--        uid_hash = open_uid_hash(p_uid)，账号须为 active。
--        幂等：同一 session_id 重复上报返回 ok + duplicate，不重复累计。
--   profile_playtime(p_user, p_days)
--     —— 官网个人主页读取（authenticated 可执行）。返回总时长、活跃天数与逐日数组。
--
-- 权限：
--   两张表启用 RLS，仅管理员可 select（明细）；普通用户与未登录访客一律走 RPC，
--   RPC 为 security definer，只暴露聚合后的时长，不暴露会话明细。
--
-- 幂等，可整段重复执行。请在 Supabase SQL Editor 中运行。
-- ============================================================

-- ---------- 1. 表 ----------
create table if not exists public.playtime_sessions (
  id          uuid primary key default gen_random_uuid(),
  session_id  text not null unique,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  account_id  uuid references public.open_accounts(id) on delete set null,
  username    text not null,
  joined_at   timestamptz not null,
  left_at     timestamptz not null,
  seconds     integer not null check (seconds >= 0 and seconds <= 172800),
  day         date not null,
  created_at  timestamptz not null default now()
);
create index if not exists idx_playtime_sessions_user
  on public.playtime_sessions (user_id, joined_at desc);
create index if not exists idx_playtime_sessions_day
  on public.playtime_sessions (day);
create index if not exists idx_playtime_sessions_account
  on public.playtime_sessions (account_id, created_at desc);

create table if not exists public.playtime_daily (
  user_id  uuid not null references public.profiles(id) on delete cascade,
  day      date not null,
  seconds  integer not null default 0 check (seconds >= 0),
  sessions integer not null default 0 check (sessions >= 0),
  primary key (user_id, day)
);
create index if not exists idx_playtime_daily_day
  on public.playtime_daily (day);

-- ---------- 2. RLS ----------
alter table public.playtime_sessions enable row level security;
alter table public.playtime_daily enable row level security;

drop policy if exists "playtime_sessions_admin_select" on public.playtime_sessions;
create policy "playtime_sessions_admin_select" on public.playtime_sessions
  for select to authenticated
  using (public.is_admin());

drop policy if exists "playtime_daily_admin_select" on public.playtime_daily;
create policy "playtime_daily_admin_select" on public.playtime_daily
  for select to authenticated
  using (public.is_admin());

-- 写入只允许经 RPC（security definer），不建 insert/update 策略

-- ---------- 3. 模组上报 ----------
create or replace function public.report_playtime(
  p_uid        text,
  p_username   text,
  p_session_id text,
  p_seconds    integer,
  p_joined_at  timestamptz default null,
  p_left_at    timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  acct       public.open_accounts;
  prof       public.profiles;
  v_now      timestamptz := now();
  v_left     timestamptz;
  v_joined   timestamptz;
  v_seconds  integer;
  v_day      date;
  v_inserted integer := 0;
  v_user     text;
  v_cnt      integer;
begin
  -- 1. 开放平台 UID 校验（与 open_api 同规则）
  select * into acct
  from public.open_accounts
  where uid_hash = public.open_uid_hash(coalesce(p_uid, ''));
  if acct.id is null then
    return jsonb_build_object('ok', false, 'error', 'UID 无效');
  end if;
  if acct.status <> 'active' then
    return jsonb_build_object('ok', false, 'error', '该开放账号已停用');
  end if;

  -- 2. 幂等键
  if p_session_id is null or length(btrim(p_session_id)) < 8 then
    return jsonb_build_object('ok', false, 'error', 'session_id 无效');
  end if;

  -- 3. 玩家
  v_user := btrim(coalesce(p_username, ''));
  if v_user = '' then
    return jsonb_build_object('ok', false, 'error', '缺少玩家昵称');
  end if;
  select * into prof
  from public.profiles
  where lower(username) = lower(v_user)
  limit 1;
  if prof.id is null then
    return jsonb_build_object('ok', false, 'error', '找不到玩家：' || v_user);
  end if;

  -- 4. 时长与时间
  if p_seconds is null or p_seconds < 1 or p_seconds > 172800 then
    return jsonb_build_object('ok', false, 'error', '时长无效（需为 1-172800 秒）');
  end if;
  v_left := coalesce(p_left_at, v_now);
  v_joined := coalesce(p_joined_at, v_left - make_interval(secs => p_seconds));
  if v_joined > v_left then
    v_joined := v_left - make_interval(secs => p_seconds);
  end if;
  v_seconds := greatest(1, least(p_seconds, 172800));
  v_day := (v_left at time zone 'Asia/Shanghai')::date;

  -- 5. 限频：每个开放账号每小时最多 240 次（正常一次会话一次上报）
  select count(*) into v_cnt
  from public.playtime_sessions
  where account_id = acct.id and created_at > now() - interval '1 hour';
  if v_cnt >= 240 then
    return jsonb_build_object('ok', false, 'error', '上报过于频繁，请稍后再试');
  end if;

  -- 6. 幂等写入
  insert into public.playtime_sessions
    (session_id, user_id, account_id, username, joined_at, left_at, seconds, day)
  values
    (btrim(p_session_id), prof.id, acct.id, prof.username, v_joined, v_left, v_seconds, v_day)
  on conflict (session_id) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 0 then
    return jsonb_build_object('ok', true, 'duplicate', true, 'day', v_day);
  end if;

  -- 7. 日汇总累加
  insert into public.playtime_daily (user_id, day, seconds, sessions)
  values (prof.id, v_day, v_seconds, 1)
  on conflict (user_id, day) do update
    set seconds  = public.playtime_daily.seconds  + excluded.seconds,
        sessions = public.playtime_daily.sessions + excluded.sessions;

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'username', prof.username,
    'seconds', v_seconds,
    'day', v_day
  );
end $function$;

revoke all on function public.report_playtime(text, text, text, integer, timestamptz, timestamptz) from public;
grant execute on function public.report_playtime(text, text, text, integer, timestamptz, timestamptz) to anon, authenticated;

-- ---------- 4. 官网读取（热力图） ----------
create or replace function public.profile_playtime(
  p_user uuid default null,
  p_days integer default 371
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_user   uuid := coalesce(p_user, auth.uid());
  v_days   integer := greatest(7, least(coalesce(p_days, 371), 731));
  v_total  bigint := 0;
  v_sess   bigint := 0;
  v_active integer := 0;
  v_last   timestamptz;
  v_json   jsonb := '[]'::jsonb;
  v_from   date;
begin
  if v_user is null then
    return jsonb_build_object('ok', false, 'error', 'not authorized');
  end if;

  v_from := (now() at time zone 'Asia/Shanghai')::date - (v_days - 1);

  select coalesce(sum(seconds), 0), coalesce(sum(sessions), 0), count(*)
    into v_total, v_sess, v_active
  from public.playtime_daily
  where user_id = v_user and seconds > 0;

  select coalesce(jsonb_agg(
           jsonb_build_object('day', day, 'seconds', seconds, 'sessions', sessions)
           order by day
         ), '[]'::jsonb)
    into v_json
  from public.playtime_daily
  where user_id = v_user and day >= v_from and seconds > 0;

  select max(left_at) into v_last
  from public.playtime_sessions
  where user_id = v_user;

  return jsonb_build_object(
    'ok', true,
    'total_seconds', v_total,
    'sessions', v_sess,
    'active_days', v_active,
    'last_played', v_last,
    'days', v_json
  );
end $function$;

revoke all on function public.profile_playtime(uuid, integer) from public;
grant execute on function public.profile_playtime(uuid, integer) to authenticated;

notify pgrst, 'reload schema';

-- ============================================================
-- 5. 诊断：执行后查看 Messages/Notices
-- ============================================================
do $$
declare
  v_tables text;
  v_funcs  text;
begin
  select string_agg(table_name, ', ' order by table_name)
    into v_tables
  from information_schema.tables
  where table_schema = 'public' and table_name in ('playtime_sessions', 'playtime_daily');
  raise notice 'playtime 表: %', coalesce(v_tables, '(无)');

  select string_agg(proname, ', ' order by proname)
    into v_funcs
  from pg_proc
  where pronamespace = 'public'::regnamespace
    and proname in ('report_playtime', 'profile_playtime');
  raise notice 'playtime 函数: %', coalesce(v_funcs, '(无)');
end $$;
