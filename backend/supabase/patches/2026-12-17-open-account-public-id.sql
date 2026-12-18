-- ============================================================
-- 2026-12-17 · 修复「审批通过」失败：open_accounts.public_id NOT NULL
--
-- 现象：
--   后台「申请审核 > OAuth 账号」点「通过」，返回
--   null value in column "public_id" of relation "open_accounts"
--   violates not-null constraint（23502）
--
-- 根因：
--   open_accounts 后来新增了 public_id（对外公开的 p_uid，非空、无默认值），
--   而 review_oauth_account_application() 的 INSERT 只写 name/status/can_*/created_at，
--   该列取不到值，触发 NOT NULL 约束。原函数把任何非 23514 的异常都直接放弃重试，
--   所以两种 INSERT 形态都在同一处失败。
--
-- 修复分两层，互为兜底：
--   1) 生成器 qn_random_public_id()：按格式产出候选值（默认 QN-XXXX-XXXX，
--      与开放平台文档中的 p_uid 示例一致），供函数与触发器复用。
--   2) 触发器 trg_open_accounts_fill_public_id：任何未提供 public_id 的插入
--      （含前端兜底直插、以后新增的代码）都自动补值——单点兜底，避免逐个改调用方。
--   3) 重写 review_oauth_account_application()：显式写入 public_id，
--      对「public_id 格式校验（23514）/唯一冲突（23505）/其它必填列（23502）」
--      分别重试，最终失败时把真实原因、SQLSTATE、尝试过的值一并返回给前端。
--
-- 幂等，可整段重复执行。请在 Supabase SQL Editor 中运行。
-- 执行后请查看 Messages/Notices，会打印 public_id 的真实列定义。
-- ============================================================

-- ---------- 1. public_id 生成器（纯函数，不访问表） ----------
create or replace function public.qn_random_public_id(p_fmt text default 'qn4')
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  c_alnum constant text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  v_out   text := '';
  v_n     int;
  i       int;
begin
  case lower(coalesce(p_fmt, 'qn4'))
    when 'qn4' then                      -- QN-XXXX-XXXX（与文档中的 p_uid 示例一致）
      v_out := 'QN-';
      for i in 1..4 loop
        v_out := v_out || substr(c_alnum, 1 + floor(random() * 36)::int, 1);
      end loop;
      v_out := v_out || '-';
      for i in 1..4 loop
        v_out := v_out || substr(c_alnum, 1 + floor(random() * 36)::int, 1);
      end loop;

    when 'digits10' then                 -- 10 位纯数字（首位非 0）
      for i in 1..10 loop
        v_n := floor(random() * 10)::int;
        if i = 1 and v_n = 0 then
          v_n := 1 + floor(random() * 9)::int;
        end if;
        v_out := v_out || v_n::text;
      end loop;

    when 'digits8' then                  -- 8 位纯数字
      for i in 1..8 loop
        v_n := floor(random() * 10)::int;
        if i = 1 and v_n = 0 then
          v_n := 1 + floor(random() * 9)::int;
        end if;
        v_out := v_out || v_n::text;
      end loop;

    when 'alnum8' then                   -- 8 位大写字母+数字
      for i in 1..8 loop
        v_out := v_out || substr(c_alnum, 1 + floor(random() * 36)::int, 1);
      end loop;

    when 'hex32' then                    -- 32 位十六进制（无横线 uuid）
      v_out := replace(gen_random_uuid()::text, '-', '');

    when 'uuid' then                     -- 标准 uuid 文本（public_id 若为 uuid 类型）
      v_out := gen_random_uuid()::text;

    else
      v_out := replace(gen_random_uuid()::text, '-', '');
  end case;

  return v_out;
end $$;

revoke all on function public.qn_random_public_id(text) from public, anon;
grant execute on function public.qn_random_public_id(text) to authenticated;

-- ---------- 2. 触发器兜底：插入时缺 public_id 自动补值 ----------
create or replace function public.open_accounts_fill_public_id()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- 用 ::text 比较，兼容 public_id 为 uuid / 整数类型的表
  if new.public_id is null or new.public_id::text = '' then
    new.public_id := public.qn_random_public_id('qn4');
  end if;
  return new;
end $$;

-- 仅在 public_id 列确实存在时挂触发器，避免老库报错
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'open_accounts' and column_name = 'public_id'
  ) then
    drop trigger if exists trg_open_accounts_fill_public_id on public.open_accounts;
    create trigger trg_open_accounts_fill_public_id
      before insert on public.open_accounts
      for each row execute function public.open_accounts_fill_public_id();
    raise notice '已挂载 trg_open_accounts_fill_public_id（public_id 缺失时自动补 QN-XXXX-XXXX）';
  else
    raise notice 'open_accounts 无 public_id 列，跳过触发器';
  end if;
end $$;

-- ---------- 3. 重写审批函数 ----------
-- 说明：open_accounts 为早期既有表，status 取值与必填列形态不固定。
--       这里对「状态取值 × public_id 格式」做组合重试：
--         * 23505（唯一冲突）-> 重新生成 public_id
--         * 23514（检查约束）-> 先换状态取值，状态耗尽再换 public_id 格式
--         * 23502（其它必填列缺失）-> 换 public_id 无意义，立即结束并回报
create or replace function public.review_oauth_account_application(
  p_id      uuid,
  p_approve boolean,
  p_note    text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_app      public.oauth_account_applications%rowtype;
  v_status   text;
  v_note     text := nullif(btrim(coalesce(p_note, '')), '');
  v_account  uuid;
  v_has_pid  boolean := false;
  v_pid      text;
  v_fmt      text;
  v_try      text;
  v_attempt  int;
  v_sql      text;
  v_err      text := null;
  v_state    text := null;
  v_cands    text[] := array['active', 'enabled', 'normal', 'approved', 'ok', 'on'];
  v_fmts     text[] := array['qn4', 'digits10', 'digits8', 'alnum8', 'hex32', 'uuid'];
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

  if v_status = 'approved' then
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'open_accounts' and column_name = 'public_id'
    ) into v_has_pid;

    foreach v_fmt in array v_fmts loop
      exit when not v_has_pid and v_fmt <> v_fmts[1];   -- 无该列时只需试一次

      for v_attempt in 1..5 loop                        -- 同一格式最多重生成 5 次
        if v_has_pid then
          v_pid := public.qn_random_public_id(v_fmt);
          v_sql := format(
            'insert into public.open_accounts '
            || '(public_id, name, status, can_get_info, can_get_power, can_checkin, can_add_power, can_deduct_power, created_at) '
            || 'values (%L, $1, $2, false, false, false, false, false, now()) returning id',
            v_pid);
        else
          v_sql := 'insert into public.open_accounts '
                || '(name, status, can_get_info, can_get_power, can_checkin, can_add_power, can_deduct_power) '
                || 'values ($1, $2, false, false, false, false, false) returning id';
        end if;

        foreach v_try in array v_cands loop
          begin
            execute v_sql into v_account using v_app.app_name, v_try;
            exit;                                       -- 插入成功
          exception
            when unique_violation then                  -- 23505：public_id 撞车
              v_account := null; v_err := sqlerrm; v_state := sqlstate;
              exit;
            when check_violation then                   -- 23514：状态值或 public_id 格式
              v_account := null; v_err := sqlerrm; v_state := sqlstate;
            when others then
              v_account := null; v_err := sqlerrm; v_state := sqlstate;
              exit;
          end;
        end loop;

        exit when v_account is not null;
        exit when v_state in ('23502', '22P02');   -- 其它必填列缺失或类型不符，换 public_id 无意义
      end loop;

      exit when v_account is not null;
      exit when v_state = '23502';
    end loop;

    if v_account is null then
      return jsonb_build_object(
        'ok', false,
        'error', coalesce(v_err, '创建开放账号失败'),
        'sqlstate', coalesce(v_state, ''),
        'public_id_present', v_has_pid,
        'public_id_tried', v_pid,
        'hint', 'open_accounts 的实际必填列/约束与预期不同，请执行本补丁末尾的诊断语句查看列定义'
      );
    end if;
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
end $$;

revoke all on function public.review_oauth_account_application(uuid, boolean, text) from public, anon;
grant execute on function public.review_oauth_account_application(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';

-- ============================================================
-- 诊断：执行后查看 Messages/Notices
-- ============================================================
do $$
declare
  v_type  text;
  v_null  text;
  v_max   int;
  v_def   text;
  v_cons  text;
  v_cols  text;
begin
  select data_type, is_nullable, character_maximum_length, column_default
    into v_type, v_null, v_max, v_def
  from information_schema.columns
  where table_schema = 'public' and table_name = 'open_accounts' and column_name = 'public_id';

  if v_type is null then
    raise notice 'open_accounts 无 public_id 列';
  else
    raise notice 'public_id => 类型:% 可空:% 最大长度:% 默认值:%',
      v_type, v_null, coalesce(v_max::text, '-'), coalesce(v_def, '(无)');
  end if;

  select string_agg(conname || ' => ' || pg_get_constraintdef(oid), ' | ')
    into v_cons
  from pg_constraint
  where conrelid = 'public.open_accounts'::regclass
    and (contype = 'c' or pg_get_constraintdef(oid) ilike '%public_id%');
  raise notice 'public_id 相关约束: %', coalesce(v_cons, '(无)');

  select string_agg(column_name || ':' || data_type
                    || case when is_nullable = 'NO' then '!' else '' end,
                    ', ' order by ordinal_position)
    into v_cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'open_accounts';
  raise notice 'open_accounts 列（! 表示 NOT NULL）: %', coalesce(v_cols, '(空)');
end $$;
