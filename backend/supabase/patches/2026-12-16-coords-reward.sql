-- ============================================================
-- 2026-12-16 · 地标坐标站：每日新增地标奖励 +200 电力
--
-- 规则：
--   1. 每个用户每个北京时间自然日最多获得 1 次地标奖励
--   2. 首次成功发布地标后调用 claim_landmark_daily_power
--      -> profiles.power +200，并写入 power_logs（kind='post'）
--   3. 同一天重复调用返回 awarded=false，不重复加电力
--   4. 每日登录电力仍由既有 claim_daily_power 负责
--
-- 幂等，可整段重复执行。请在 Supabase SQL Editor 中运行。
-- ============================================================

create table if not exists public.coords_landmark_rewards (
  user_id       uuid not null references auth.users(id) on delete cascade,
  reward_date   date not null,
  landmark_id   text not null,
  landmark_name text,
  amount        integer not null default 200,
  created_at    timestamptz not null default now(),
  primary key (user_id, reward_date)
);

alter table public.coords_landmark_rewards enable row level security;

drop policy if exists "coords_rewards_select" on public.coords_landmark_rewards;
create policy "coords_rewards_select" on public.coords_landmark_rewards
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

create or replace function public.claim_landmark_daily_power(
  p_landmark_id   text,
  p_landmark_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid      uuid := auth.uid();
  v_today    date := (now() at time zone 'Asia/Shanghai')::date;
  v_status   text;
  v_power    integer;
  v_inserted uuid;
begin
  if v_uid is null then
    raise exception '请先登录' using errcode = '42501';
  end if;
  if p_landmark_id is null or char_length(btrim(p_landmark_id)) < 1 then
    raise exception '地标标识无效' using errcode = '22023';
  end if;

  select status into v_status from public.profiles where id = v_uid;
  if not found then
    raise exception '用户档案不存在' using errcode = '22023';
  end if;
  if v_status = 'banned' then
    raise exception '账号已被封禁' using errcode = '42501';
  end if;

  insert into public.coords_landmark_rewards (user_id, reward_date, landmark_id, landmark_name, amount)
  values (v_uid, v_today, left(btrim(p_landmark_id), 120), left(coalesce(p_landmark_name, ''), 120), 200)
  on conflict (user_id, reward_date) do nothing
  returning user_id into v_inserted;

  if v_inserted is null then
    return jsonb_build_object('ok', true, 'awarded', false, 'amount', 0, 'reason', '今日地标奖励已领取');
  end if;

  update public.profiles
     set power = coalesce(power, 0) + 200
   where id = v_uid
  returning power into v_power;

  insert into public.power_logs (user_id, amount, kind, note)
  values (v_uid, 200, 'post', '发布地标奖励：' || left(coalesce(p_landmark_name, ''), 60));

  return jsonb_build_object('ok', true, 'awarded', true, 'amount', 200, 'power', v_power);
end $$;

revoke all on function public.claim_landmark_daily_power(text, text) from public, anon;
grant execute on function public.claim_landmark_daily_power(text, text) to authenticated;

notify pgrst, 'reload schema';
