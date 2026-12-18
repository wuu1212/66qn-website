-- ============================================================
-- 2026-12-18 · 修复「审批通过」失败：open_accounts 缺 uid_enc
--
-- 报错：null value in column "uid_enc" of relation "open_accounts"
--       violates not-null constraint（23502）
--
-- 根因：
--   open_accounts 是线上既有表，后被追加了 uid_enc / uid_hash / public_id
--   等必填列。库里本有专用创建入口 admin_create_open_account()，
--   但 review_oauth_account_application() 一直在自己拼 insert 语句，
--   只写 name/status/can_* 这几列，于是每撞上一个新加的必填列就报一次错
--   （先 public_id，再 uid_enc，逐个打补丁只会继续撞）。
--
-- 本补丁：
--   1) 抽出公共创建函数 public.open_account_create_row()
--      —— 与 admin_create_open_account 使用完全相同的列填充逻辑：
--         public_id = 'op_' + 10 位 hex（与线上 7 条既有数据同格式）
--         uid       = 'ok_' + 48 位 hex
--         uid_enc   = base64(pgp_sym_encrypt(uid, account_secret))
--         uid_hash  = open_uid_hash(uid)   ← open_api 靠它匹配 p_uid
--      不设置 source / status / created_at，交给表默认值，
--      避免与可能存在的 check 约束冲突。
--   2) 重写 review_oauth_account_application()：approved 分支改为调用上述函数，
--      删除原先「换 public_id 格式 × 换状态取值」的盲目重试。
--   3) 诊断：列出所有 NOT NULL 且无默认值的列，确认没有第三个必填列遗漏。
--
-- 语义确认（来自 open_api 定义）：
--   p_uid 就是 uid（'ok_...'），不是 public_id，也不是主键 id。
--   明文 uid 从不落库，只存加密值与哈希值。
--
-- 幂等，可整段重复执行。
-- ============================================================

-- ---------- 1. 公共创建函数 ----------
-- 不做权限校验（由调用方负责），故 revoke 掉对外 execute，仅限 SECURITY DEFINER 内部调用
create or replace function public.open_account_create_row(
  p_name          text,
  p_bind_username text  default '',
  p_caps          jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid    text;
  v_pub    text;
  v_secret text;
  v_id     uuid;
begin
  if p_name is null or length(btrim(p_name)) < 1 then
    raise exception '请填写应用名称' using errcode = '22023';
  end if;

  select value into v_secret from public.app_secrets where key = 'account_secret';
  if v_secret is null then
    v_secret := '66qn-default-secret-change-me';
  end if;

  v_uid := 'ok_' || encode(extensions.gen_random_bytes(24), 'hex');
  v_pub := 'op_' || substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 10);

  insert into public.open_accounts
    (public_id, name, bind_username, uid_enc, uid_hash,
     can_get_info, can_get_power, can_checkin, can_add_power, can_deduct_power)
  values (
    v_pub, btrim(p_name), coalesce(btrim(p_bind_username), ''),
    encode(extensions.pgp_sym_encrypt(v_uid, v_secret), 'base64'),
    public.open_uid_hash(v_uid),
    coalesce((p_caps->>'get_info')::boolean,     false),
    coalesce((p_caps->>'get_power')::boolean,    false),
    coalesce((p_caps->>'checkin')::boolean,      false),
    coalesce((p_caps->>'add_power')::boolean,    false),
    coalesce((p_caps->>'deduct_power')::boolean, false))
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'public_id', v_pub, 'uid', v_uid);
end $function$;

revoke all on function public.open_account_create_row(text, text, jsonb) from public, anon, authenticated;

-- ---------- 2. 重写审批函数 ----------
create or replace function public.review_oauth_account_application(
  p_id      uuid,
  p_approve boolean,
  p_note    text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $function$
declare
  v_app     public.oauth_account_applications%rowtype;
  v_status  text;
  v_note    text := nullif(btrim(coalesce(p_note, '')), '');
  v_account uuid;
  v_pid     text;
  v_created jsonb;
begin
  if not public.is_admin() then
    raise exception '没有权限执行此操作' using errcode = '42501';
  end if;

  select * into v_app
  from public.oauth_account_applications
  where id = p_id
  for update;
  if not found then
    raise exception '申请不存在' using errcode = '22023';
  end if;
  if v_app.status <> 'pending' then
    raise exception '该申请已处理' using errcode = '22023';
  end if;

  v_status := case when coalesce(p_approve, false) then 'approved' else 'rejected' end;

  -- 通过：交给公共创建函数，权限位默认全 false（最小权限）
  -- bind_username 留空 —— 申请表未记录目标玩家，留空表示该应用可操作任意玩家，
  -- 与 open_api 的越权判断（bind_username <> '' 才限制）一致
  if v_status = 'approved' then
    begin
      v_created := public.open_account_create_row(v_app.app_name, '', '{}'::jsonb);
    exception when others then
      return jsonb_build_object(
        'ok', false,
        'error', sqlerrm,
        'sqlstate', sqlstate,
        'hint', '创建开放账号失败；若为 23502，请执行本补丁末尾诊断，查看是否还有其它 NOT NULL 无默认值的列'
      );
    end;
    v_account := (v_created->>'id')::uuid;
    v_pid     := v_created->>'public_id';
  end if;

  begin
    update public.oauth_account_applications
       set status          = v_status,
           note            = v_note,
           open_account_id = v_account,
           reviewed_by     = auth.uid(),
           reviewed_at     = now(),
           updated_at      = now()
     where id = p_id;
  exception when others then
    return jsonb_build_object('ok', false, 'error', sqlerrm, 'sqlstate', sqlstate);
  end;

  return jsonb_build_object(
    'ok', true,
    'status', v_status,
    'open_account_id', v_account,
    'public_id', v_pid
  );
end $function$;

revoke all on function public.review_oauth_account_application(uuid, boolean, text) from public, anon;
grant execute on function public.review_oauth_account_application(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';

-- ============================================================
-- 3. 诊断：执行后查看 Messages/Notices
-- ============================================================
do $$
declare
  v_required text;
  v_all      text;
  v_trig     text;
begin
  -- 所有「NOT NULL 且无默认值」的列 —— 这些才是插入时必须显式赋值的列
  select string_agg(column_name, ', ' order by ordinal_position)
    into v_required
  from information_schema.columns
  where table_schema = 'public' and table_name = 'open_accounts'
    and is_nullable = 'NO' and column_default is null;
  raise notice 'open_accounts 必填且无默认值的列: %', coalesce(v_required, '(无)');

  select string_agg(column_name, ', ' order by ordinal_position)
    into v_all
  from information_schema.columns
  where table_schema = 'public' and table_name = 'open_accounts';
  raise notice 'open_accounts 全部列: %', coalesce(v_all, '(空)');

  select string_agg(tgname, ', ')
    into v_trig
  from pg_trigger
  where tgrelid = 'public.open_accounts'::regclass and not tgisinternal;
  raise notice 'open_accounts 触发器: %', coalesce(v_trig, '(无)');

  raise notice '若「必填且无默认值的列」中出现 bind_username / uid_hash 之外的名称，请回贴本条输出';
end $$;
