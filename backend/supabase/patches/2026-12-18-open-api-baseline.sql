-- ============================================================
-- 2026-12-18 · 开放平台核心函数基线（从线上数据库导出）
--
-- 背景：这五个函数此前只存在于线上数据库，仓库内没有任何补丁定义它们。
--       一旦重建数据库（或迁移到新项目），开放平台能力会整体消失，
--       且 review_oauth_account_application 的插入会重新撞 NOT NULL 错误。
--
-- 本文件内容来源：2026-12-18 从生产库 pg_get_functiondef() 原样导出，
--       仅作归档与重建用，未修改业务逻辑。
--
-- 函数清单：
--   admin_create_open_account(p_name, p_bind_username, p_caps)  -- 管理员创建
--   admin_view_open_uid(p_account)                              -- 管理员查看 UID 明文
--   claim_open_account()                                        -- 玩家自助领取
--   open_api(p_uid, p_action, p_username, p_amount)             -- 模组调用入口
--   view_my_open_uid()                                          -- 玩家查看自己的 UID
--
-- 依赖（缺一不可，须先存在）：
--   public.is_admin()、public.profiles、public.open_accounts、
--   public.power_logs、public.app_secrets(key='account_secret')、
--   public.open_uid_hash(text)、public.open_log_request(...)、
--   extensions.gen_random_bytes()、extensions.pgp_sym_encrypt/decrypt()
--
-- 幂等：全部 create or replace，可重复执行。
-- ============================================================

-- ---------- 管理员创建开放账号 ----------
CREATE OR REPLACE FUNCTION public.admin_create_open_account(p_name text, p_bind_username text, p_caps jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  uid text; pub text; new_id uuid; secret text;
begin
  if not public.is_admin() then raise exception 'not authorized'; end if;
  if p_name is null or length(btrim(p_name)) < 1 then raise exception '请填写应用名称'; end if;
  if p_bind_username is not null and btrim(p_bind_username) <> '' then
    if not exists (select 1 from public.profiles where lower(username) = lower(btrim(p_bind_username))) then
      raise exception '绑定的玩家昵称不存在：%', btrim(p_bind_username);
    end if;
  end if;
  select value into secret from public.app_secrets where key = 'account_secret';
  if secret is null then secret := '66qn-default-secret-change-me'; end if;
  uid := 'ok_' || encode(extensions.gen_random_bytes(24), 'hex');
  pub := 'op_' || substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 10);
  insert into public.open_accounts
    (public_id, name, bind_username, uid_enc, uid_hash,
     can_get_info, can_get_power, can_checkin, can_add_power, can_deduct_power)
  values (
    pub, btrim(p_name), coalesce(btrim(p_bind_username), ''),
    encode(extensions.pgp_sym_encrypt(uid, secret), 'base64'),
    public.open_uid_hash(uid),
    coalesce((p_caps->>'get_info')::boolean, false),
    coalesce((p_caps->>'get_power')::boolean, false),
    coalesce((p_caps->>'checkin')::boolean, false),
    coalesce((p_caps->>'add_power')::boolean, false),
    coalesce((p_caps->>'deduct_power')::boolean, false))
  returning id into new_id;
  return jsonb_build_object('id', new_id, 'public_id', pub, 'uid', uid);
end $function$;

-- ---------- 管理员查看指定账号的 UID 明文 ----------
CREATE OR REPLACE FUNCTION public.admin_view_open_uid(p_account uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare secret text;
begin
  if not public.is_admin() then raise exception 'not authorized'; end if;
  select value into secret from public.app_secrets where key = 'account_secret';
  if secret is null then secret := '66qn-default-secret-change-me'; end if;
  return extensions.pgp_sym_decrypt(
    decode((select uid_enc from public.open_accounts where id = p_account), 'base64'), secret);
end $function$;

-- ---------- 玩家自助领取 ----------
CREATE OR REPLACE FUNCTION public.claim_open_account()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare uid uuid := auth.uid();
declare me public.profiles;
declare new_uid text; pub text; new_id uuid; secret text; existing uuid; existing_pub text;
begin
  if uid is null then raise exception 'not authorized'; end if;
  select * into me from public.profiles where id = uid;
  if me.id is null then raise exception 'profile not found'; end if;
  if me.username is null or btrim(me.username) = '' then raise exception '请先设置昵称'; end if;

  -- 已领取过：返回公开 ID，不返回 UID 明文（查看用 view_my_open_uid）
  select id, public_id into existing, existing_pub from public.open_accounts
  where bind_username = me.username and source = 'self' limit 1;
  if existing is not null then
    return jsonb_build_object('is_new', false, 'public_id', existing_pub);
  end if;

  select value into secret from public.app_secrets where key = 'account_secret';
  if secret is null then secret := '66qn-default-secret-change-me'; end if;

  new_uid := 'ok_' || encode(extensions.gen_random_bytes(24), 'hex');
  pub := 'op_' || substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 10);

  insert into public.open_accounts
    (public_id, name, bind_username, uid_enc, uid_hash, source,
     can_get_info, can_get_power, can_checkin, can_add_power, can_deduct_power)
  values (
    pub, '玩家自助 · ' || me.username, me.username,
    encode(extensions.pgp_sym_encrypt(new_uid, secret), 'base64'),
    public.open_uid_hash(new_uid), 'self',
    true, true, true, false, false)
  returning id into new_id;

  return jsonb_build_object('is_new', true, 'public_id', pub, 'uid', new_uid);
end $function$;

-- ---------- 模组调用入口 ----------
CREATE OR REPLACE FUNCTION public.open_api(p_uid text, p_action text, p_username text DEFAULT NULL::text, p_amount integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  acct public.open_accounts;
  prof public.profiles;
  uname text;
  today date := (now() at time zone 'Asia/Shanghai')::date;
  last_day date;
  gained integer := 0;
  delta integer;
  new_power integer;
  res jsonb;
  ok boolean := true;
  errmsg text := '';
  cnt integer;
  reward integer := 60000;
begin
  -- 1. 验证 UID
  select * into acct from public.open_accounts where uid_hash = public.open_uid_hash(coalesce(p_uid, ''));
  if acct.id is null then
    return jsonb_build_object('ok', false, 'error', 'UID 无效');
  end if;
  if acct.status <> 'active' then
    return jsonb_build_object('ok', false, 'error', '该开放账号已停用');
  end if;

  -- 2. 限频：每个开放账号每小时最多 120 次（含失败调用）
  select count(*) into cnt from public.open_api_logs
  where account_id = acct.id and created_at > now() - interval '1 hour';
  if cnt >= 120 then
    return jsonb_build_object('ok', false, 'error', '调用太频繁（每小时限 120 次），请稍后再试');
  end if;

  -- 3. ping：连通性测试，无需权限，不计安装
  if p_action = 'ping' then
    perform public.open_log_request(acct.id, 'ping', '', null, true, '');
    return jsonb_build_object('ok', true, 'public_id', acct.public_id, 'name', acct.name, 'bind_username', acct.bind_username);
  end if;

  -- 4. 解析目标玩家
  uname := coalesce(nullif(btrim(coalesce(p_username, '')), ''), acct.bind_username);
  if uname is null or uname = '' then
    perform public.open_log_request(acct.id, p_action, '', null, false, '未指定玩家昵称');
    return jsonb_build_object('ok', false, 'error', '未指定玩家昵称，且该开放账号未绑定玩家');
  end if;
  if acct.bind_username <> '' and lower(uname) <> lower(acct.bind_username) then
    perform public.open_log_request(acct.id, p_action, uname, p_amount, false, '越权操作');
    return jsonb_build_object('ok', false, 'error', '该开放账号只能操作绑定的玩家：' || acct.bind_username);
  end if;
  select * into prof from public.profiles where lower(username) = lower(uname);
  if prof.id is null then
    perform public.open_log_request(acct.id, p_action, uname, p_amount, false, '玩家不存在');
    return jsonb_build_object('ok', false, 'error', '找不到玩家：' || uname);
  end if;
  if prof.status = 'banned' then
    perform public.open_log_request(acct.id, p_action, uname, p_amount, false, '玩家已封禁');
    return jsonb_build_object('ok', false, 'error', '该玩家已被封禁');
  end if;

  -- 5. 各操作
  if p_action = 'get_info' then
    if not acct.can_get_info then
      ok := false; errmsg := '该开放账号未开通「查询账号信息」权限';
    else
      res := jsonb_build_object('ok', true, 'username', prof.username, 'game_id', prof.game_id,
        'bio', prof.bio, 'power', prof.power, 'status', prof.status, 'created_at', prof.created_at);
    end if;

  elsif p_action = 'get_power' then
    if not acct.can_get_power then
      ok := false; errmsg := '该开放账号未开通「查询电力」权限';
    else
      res := jsonb_build_object('ok', true, 'username', prof.username, 'power', prof.power);
    end if;

  elsif p_action = 'checkin' then
    if not acct.can_checkin then
      ok := false; errmsg := '该开放账号未开通「每日签到」权限';
    else
      select (created_at at time zone 'Asia/Shanghai')::date into last_day
      from public.power_logs
      where user_id = prof.id and kind = 'daily'
      order by created_at desc limit 1;
      if last_day is not null and last_day >= today then
        gained := 0;
      else
        insert into public.power_logs (user_id, amount, kind, note)
        values (prof.id, 100, 'daily', '每日登录赠送');
        update public.profiles set power = coalesce(power, 0) + 100 where id = prof.id;
        gained := 100;
      end if;
      select power into new_power from public.profiles where id = prof.id;
      res := jsonb_build_object('ok', true, 'username', prof.username, 'gained', gained, 'power', new_power);
    end if;

  elsif p_action = 'add_power' or p_action = 'deduct_power' then
    if p_action = 'add_power' and not acct.can_add_power then
      ok := false; errmsg := '该开放账号未开通「增加电力」权限';
    elsif p_action = 'deduct_power' and not acct.can_deduct_power then
      ok := false; errmsg := '该开放账号未开通「扣减电力」权限';
    elsif p_amount is null or p_amount < 1 or p_amount > 100000 then
      ok := false; errmsg := '电力数量需在 1-100000 之间';
    elsif p_action = 'deduct_power' and coalesce(prof.power, 0) < p_amount then
      ok := false; errmsg := '电力不足，当前 ' || coalesce(prof.power, 0);
    else
      delta := case when p_action = 'add_power' then p_amount else -p_amount end;
      insert into public.power_logs (user_id, amount, kind, note)
      values (prof.id, delta, 'open', '开放平台（' || acct.name || '）');
      update public.profiles set power = coalesce(power, 0) + delta where id = prof.id
      returning power into new_power;
      res := jsonb_build_object('ok', true, 'username', prof.username, 'power', new_power, 'amount', delta);
    end if;

  else
    ok := false; errmsg := '未知操作：' || coalesce(p_action, '');
  end if;

  perform public.open_log_request(acct.id, p_action, uname, p_amount, ok, errmsg);
  if not ok then
    return jsonb_build_object('ok', false, 'error', errmsg);
  end if;

  -- 6. 首次安装奖励：仅玩家自助账号，首次非 ping 成功调用触发，只发一次
  if acct.source = 'self' and not acct.install_rewarded then
    update public.open_accounts set install_rewarded = true
    where id = acct.id and install_rewarded = false;
    if found then
      insert into public.power_logs (user_id, amount, kind, note)
      values (prof.id, reward, 'skill', 'AI 技能安装奖励');
      update public.profiles set power = coalesce(power, 0) + reward where id = prof.id;
      res := res || jsonb_build_object('install_reward', reward);
    end if;
  end if;

  return res;
end $function$;

-- ---------- 玩家查看自己的 UID ----------
CREATE OR REPLACE FUNCTION public.view_my_open_uid()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare uid uuid := auth.uid();
declare me public.profiles;
declare acct_id uuid; secret text;
begin
  if uid is null then raise exception 'not authorized'; end if;
  select * into me from public.profiles where id = uid;
  select id into acct_id from public.open_accounts
  where bind_username = me.username and source = 'self' limit 1;
  if acct_id is null then return null; end if;
  select value into secret from public.app_secrets where key = 'account_secret';
  if secret is null then secret := '66qn-default-secret-change-me'; end if;
  return extensions.pgp_sym_decrypt(
    decode((select uid_enc from public.open_accounts where id = acct_id), 'base64'), secret);
end $function$;

-- ---------- 权限 ----------
-- open_api 供模组以 anon key 调用，必须对 anon 开放
grant execute on function public.open_api(text, text, text, integer) to anon, authenticated;
-- 其余三个仅登录用户可用（内部再由 is_admin() / auth.uid() 二次校验）
grant execute on function public.admin_create_open_account(text, text, jsonb) to authenticated;
grant execute on function public.admin_view_open_uid(uuid) to authenticated;
grant execute on function public.claim_open_account() to authenticated;
grant execute on function public.view_my_open_uid() to authenticated;

notify pgrst, 'reload schema';
