-- ===== 2026-12-12-profiles-guard.sql =====
-- ============================================================
-- 2026-12-12 · profiles 越权修复
--
-- 背景：原策略 profiles_update 只写了 USING，没有 WITH CHECK。
--       PostgreSQL 在 UPDATE 时会把 USING 当作新行的校验条件，
--       而自更新时 id = auth.uid() 恒成立，导致任何登录用户都能：
--         1) 把 role 改成 admin，从而通过 is_admin() 拿到后台全部写权限
--         2) 把 status 改回 active，自助解封
--         3) 直接改 power，伪造电力余额
--
-- 本补丁做两件事：
--   1) 重建策略，补上 WITH CHECK
--   2) 加行级触发器，锁死敏感列（role/status/power/邀请码/email）
--
-- 幂等，可整段重复执行。请在 Supabase SQL Editor 中运行。
-- ============================================================

-- 1. 策略：本人或管理员可更新，且新行同样受限
drop policy if exists "profiles_update" on public.profiles;
create policy "profiles_update" on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- 2. 触发器：非管理员不得修改敏感列
--    注意：这里刻意不加 security definer，
--    否则 current_user 会变成函数属主，无法区分「客户端直连」与「服务端函数调用」。
create or replace function public.guard_profile_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- 服务端函数（security definer）执行时 current_user 不是 authenticated，
  -- 例如 claim_daily_power / admin_add_power 需要更新 power，必须放行。
  if current_user <> 'authenticated' then
    return new;
  end if;

  -- 管理员放行
  if public.is_admin() then
    return new;
  end if;

  if new.role          is distinct from old.role
     or new.status        is distinct from old.status
     or new.power         is distinct from old.power
     or new.invite_code   is distinct from old.invite_code
     or new.invited_by    is distinct from old.invited_by
     or new.invite_count  is distinct from old.invite_count
     or new.email         is distinct from old.email
  then
    raise exception '没有权限修改该字段' using errcode = '42501';
  end if;

  return new;
end $$;

drop trigger if exists trg_guard_profile_columns on public.profiles;
create trigger trg_guard_profile_columns
  before update on public.profiles
  for each row execute function public.guard_profile_columns();

-- 3. 自检（可选，执行后看结果）
-- select public.is_admin();

-- ===== 2026-12-13-developer.sql =====
-- ============================================================
-- 2026-12-13 · 开发者账号与「升级为开发者」申请审批
--
-- 数据结构：
--   public.profiles.is_developer      boolean      是否开发者
--   public.profiles.developer_since  timestamptz  升级时间
--   public.developer_applications                申请单
--     id / user_id / reason / status / note / reviewed_by /
--     reviewed_at / created_at / updated_at
--     status: pending -> approved | rejected
--
-- 状态流转：
--   1. 登录用户调用 submit_developer_application(reason)
--      -> 生成 pending 申请（同一用户同时仅允许 1 条 pending）
--   2. 管理员在后台「申请审核 > 开发者申请」查看 pending
--   3. 管理员调用 review_developer_application(id, approve, note)
--      -> approved：申请单 approved + profiles.is_developer=true
--      -> rejected：申请单 rejected + 记录驳回原因，账号不变
--   4. 个人主页根据 profiles.is_developer 展示「开发者」铭牌
--
-- 安全边界：
--   * 前端不写 profiles 的开发者字段；列级触发器锁死自助修改
--   * 审批 RPC 用 security definer + public.is_admin() 做服务端二次校验
--   * RLS：本人只读自己的申请；仅管理员可改；无人可删
--
-- 幂等，可整段重复执行。请在 Supabase SQL Editor 中运行。
-- 依赖：先执行 2026-12-12-profiles-guard.sql
-- ============================================================

-- 1. profiles 增加开发者标记
alter table public.profiles
  add column if not exists is_developer boolean not null default false,
  add column if not exists developer_since timestamptz;

-- 2. 申请单表
create table if not exists public.developer_applications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  reason      text not null,
  status      text not null default 'pending'
              check (status in ('pending', 'approved', 'rejected')),
  note        text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists idx_dev_apps_created
  on public.developer_applications (created_at desc);
create index if not exists idx_dev_apps_user
  on public.developer_applications (user_id, created_at desc);
create unique index if not exists uq_dev_apps_one_pending
  on public.developer_applications (user_id) where status = 'pending';

alter table public.developer_applications enable row level security;

drop policy if exists "dev_apps_select" on public.developer_applications;
create policy "dev_apps_select" on public.developer_applications
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "dev_apps_insert" on public.developer_applications;
create policy "dev_apps_insert" on public.developer_applications
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and char_length(btrim(reason)) between 2 and 500
  );

drop policy if exists "dev_apps_update" on public.developer_applications;
create policy "dev_apps_update" on public.developer_applications
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 不创建 delete 策略：任何客户端都不能删除申请单

-- 3. 提交申请（服务端校验：登录、原因长度、已是开发者、重复 pending）
create or replace function public.submit_developer_application(p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid    uuid := auth.uid();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_id     uuid;
begin
  if v_uid is null then
    raise exception '请先登录' using errcode = '42501';
  end if;
  if char_length(v_reason) < 2 or char_length(v_reason) > 500 then
    raise exception '申请原因需为 2–500 字' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles where id = v_uid and is_developer) then
    raise exception '已是开发者账号' using errcode = '22023';
  end if;
  if exists (select 1 from public.developer_applications where user_id = v_uid and status = 'pending') then
    raise exception '已有待审核申请，请等待管理员处理' using errcode = '22023';
  end if;

  insert into public.developer_applications (user_id, reason)
  values (v_uid, v_reason)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id, 'status', 'pending');
end $$;

-- 4. 审批（仅管理员；通过时原子升级账号）
create or replace function public.review_developer_application(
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
  v_app    public.developer_applications%rowtype;
  v_status text;
  v_note   text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception '没有权限执行此操作' using errcode = '42501';
  end if;

  select * into v_app from public.developer_applications where id = p_id for update;
  if not found then
    raise exception '申请不存在' using errcode = '22023';
  end if;
  if v_app.status <> 'pending' then
    raise exception '该申请已处理' using errcode = '22023';
  end if;

  v_status := case when coalesce(p_approve, false) then 'approved' else 'rejected' end;

  update public.developer_applications
     set status      = v_status,
         note        = v_note,
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         updated_at  = now()
   where id = p_id;

  if v_status = 'approved' then
    update public.profiles
       set is_developer    = true,
           developer_since = coalesce(developer_since, now())
     where id = v_app.user_id;
  end if;

  return jsonb_build_object('ok', true, 'status', v_status, 'user_id', v_app.user_id);
end $$;

revoke all on function public.submit_developer_application(text) from public, anon;
grant execute on function public.submit_developer_application(text) to authenticated;
revoke all on function public.review_developer_application(uuid, boolean, text) from public, anon;
grant execute on function public.review_developer_application(uuid, boolean, text) to authenticated;

-- 5. 扩展示有列级保护：禁止登录用户自助把 is_developer 改成 true
--    保留 2026-12-12-profiles-guard.sql 的全部原有保护列
create or replace function public.guard_profile_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- 服务端函数（security definer）执行时 current_user 不是 authenticated，
  -- 例如 claim_daily_power / review_developer_application 必须放行。
  if current_user <> 'authenticated' then
    return new;
  end if;

  if public.is_admin() then
    return new;
  end if;

  if new.role             is distinct from old.role
     or new.status           is distinct from old.status
     or new.power            is distinct from old.power
     or new.invite_code      is distinct from old.invite_code
     or new.invited_by       is distinct from old.invited_by
     or new.invite_count     is distinct from old.invite_count
     or new.email            is distinct from old.email
     or new.is_developer     is distinct from old.is_developer
     or new.developer_since  is distinct from old.developer_since
  then
    raise exception '没有权限修改该字段' using errcode = '42501';
  end if;

  return new;
end $$;

drop trigger if exists trg_guard_profile_columns on public.profiles;
create trigger trg_guard_profile_columns
  before update on public.profiles
  for each row execute function public.guard_profile_columns();

-- 6. 通知 PostgREST 重新加载 schema（关键：否则新表/新字段仍报 404 或字段不存在）
notify pgrst, 'reload schema';

-- 7. 自检（可选）
-- select column_name, data_type from information_schema.columns
--  where table_schema='public' and table_name='developer_applications';
-- select public.is_admin();

-- ===== 2026-12-13-antifraud.sql =====
-- ============================================================
-- 2026-12-13 · 反诈专区内容（标准 Markdown，后台可编辑）
--
-- 数据结构：public.antifraud_content 单行表（id='main'）
--   markdown    完整 Markdown 文本
--   updated_at  最近更新时间
--   updated_by  最近更新的管理员
--
-- 状态流转：
--   管理员在后台「顶部横幅与开关 > 反诈专区内容」编辑 Markdown
--     -> admin_update_antifraud(p_markdown)
--     -> security definer + public.is_admin() 服务端二次校验
--     -> upsert 单行；前台 /anti-fraud 读取后安全渲染
--   未执行本补丁或表为空时，前台使用内置默认 Markdown（含公益声明）。
--
-- 幂等，可整段重复执行。请在 Supabase SQL Editor 中运行。
-- 依赖：先执行 2026-12-12-profiles-guard.sql
-- ============================================================

create table if not exists public.antifraud_content (
  id          text primary key check (id = 'main'),
  markdown    text not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) on delete set null
);

insert into public.antifraud_content (id, markdown)
values ('main', '')
on conflict (id) do nothing;

alter table public.antifraud_content enable row level security;

drop policy if exists "antifraud_read" on public.antifraud_content;
create policy "antifraud_read" on public.antifraud_content
  for select using (true);

create or replace function public.admin_update_antifraud(p_markdown text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_text text := btrim(coalesce(p_markdown, ''));
begin
  if not public.is_admin() then
    raise exception '没有权限执行此操作' using errcode = '42501';
  end if;
  if char_length(v_text) < 10 or char_length(v_text) > 50000 then
    raise exception '内容长度需在 10–50000 字之间' using errcode = '22023';
  end if;

  insert into public.antifraud_content (id, markdown, updated_at, updated_by)
  values ('main', v_text, now(), auth.uid())
  on conflict (id) do update
    set markdown   = excluded.markdown,
        updated_at = now(),
        updated_by = auth.uid();

  return jsonb_build_object('ok', true, 'updated_at', now());
end $$;

revoke all on function public.admin_update_antifraud(text) from public, anon;
grant execute on function public.admin_update_antifraud(text) to authenticated;

-- 通知 PostgREST 重新加载 schema（关键：否则新表/新函数仍报 404）
notify pgrst, 'reload schema';

-- 自检（可选）
-- select id, length(markdown), updated_at from public.antifraud_content;

-- ===== 2026-12-16-oauth-account.sql =====
-- ============================================================
-- 2026-12-16 · 个人申请创建 OAuth 登录账号（需管理员审核）
--
-- 数据结构：
--   public.oauth_account_applications
--     id / user_id / app_name / reason / redirect_uri / status /
--     note / open_account_id / reviewed_by / reviewed_at /
--     created_at / updated_at
--     status: pending -> approved | rejected
--
-- 状态流转：
--   1. 登录用户在开放平台提交申请
--      submit_oauth_account_application(app_name, reason, redirect_uri)
--      -> pending（同一用户同时仅允许 1 条 pending）
--   2. 管理员在后台「申请审核 > OAuth 账号」审批
--   3. review_oauth_account_application(id, approve, note)
--      -> approved：在 public.open_accounts 创建账号，并回填 open_account_id
--      -> rejected：记录驳回原因，不创建账号
--   4. 开放平台向申请人展示 open_account_id（即 p_uid）与审批状态
--
-- 安全边界：
--   * RLS：本人只读自己的申请；仅管理员可改；无人可删
--   * 审批 RPC 为 security definer，且用 public.is_admin() 做服务端二次校验
--   * open_accounts 新账号默认最小权限：所有 can_* 权限位为 false
--
-- 幂等，可整段重复执行。请在 Supabase SQL Editor 中运行。
-- 依赖：public.open_accounts(id uuid, name, status, can_* , created_at)
-- ============================================================

create table if not exists public.oauth_account_applications (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  app_name        text not null,
  reason          text not null,
  redirect_uri    text,
  status          text not null default 'pending'
                  check (status in ('pending', 'approved', 'rejected')),
  note            text,
  open_account_id uuid references public.open_accounts(id) on delete set null,
  reviewed_by     uuid references auth.users(id) on delete set null,
  reviewed_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists idx_oauth_apps_created
  on public.oauth_account_applications (created_at desc);
create index if not exists idx_oauth_apps_user
  on public.oauth_account_applications (user_id, created_at desc);
create unique index if not exists uq_oauth_apps_one_pending
  on public.oauth_account_applications (user_id) where status = 'pending';

alter table public.oauth_account_applications enable row level security;

drop policy if exists "oauth_apps_select" on public.oauth_account_applications;
create policy "oauth_apps_select" on public.oauth_account_applications
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "oauth_apps_insert" on public.oauth_account_applications;
create policy "oauth_apps_insert" on public.oauth_account_applications
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and char_length(btrim(app_name)) between 2 and 60
    and char_length(btrim(reason)) between 2 and 500
  );

drop policy if exists "oauth_apps_update" on public.oauth_account_applications;
create policy "oauth_apps_update" on public.oauth_account_applications
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 不创建 delete 策略：任何客户端都不能删除申请单

-- 提交申请
create or replace function public.submit_oauth_account_application(
  p_app_name     text,
  p_reason       text,
  p_redirect_uri text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid    uuid := auth.uid();
  v_name   text := btrim(coalesce(p_app_name, ''));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_uri    text := nullif(btrim(coalesce(p_redirect_uri, '')), '');
  v_id     uuid;
begin
  if v_uid is null then
    raise exception '请先登录' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 60 then
    raise exception '账号名称需为 2–60 字' using errcode = '22023';
  end if;
  if char_length(v_reason) < 2 or char_length(v_reason) > 500 then
    raise exception '申请原因需为 2–500 字' using errcode = '22023';
  end if;
  if v_uri is not null and (v_uri !~* '^https?://' or char_length(v_uri) > 300) then
    raise exception '回调地址需以 http:// 或 https:// 开头且不超过 300 字符' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.oauth_account_applications
    where user_id = v_uid and status = 'pending'
  ) then
    raise exception '已有待审核的 OAuth 账号申请，请等待管理员处理' using errcode = '22023';
  end if;

  insert into public.oauth_account_applications (user_id, app_name, reason, redirect_uri)
  values (v_uid, v_name, v_reason, v_uri)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id, 'status', 'pending');
end $$;

-- 审批：通过时在 open_accounts 创建账号（最小权限）
-- 说明：open_accounts 为早期既有表，其 status 取值与必填列形态不固定，
--       且后来新增了 public_id（对外 p_uid，NOT NULL 无默认值）。
--       这里对「状态取值 × public_id 格式」做组合重试：
--         23505 唯一冲突 -> 重新生成 public_id
--         23514 检查约束 -> 先换状态取值，状态耗尽再换 public_id 格式
--         23502 其它必填列缺失 -> 换 public_id 无意义，立即结束并回报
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
    when 'qn4' then
      v_out := 'QN-';
      for i in 1..4 loop
        v_out := v_out || substr(c_alnum, 1 + floor(random() * 36)::int, 1);
      end loop;
      v_out := v_out || '-';
      for i in 1..4 loop
        v_out := v_out || substr(c_alnum, 1 + floor(random() * 36)::int, 1);
      end loop;
    when 'digits10' then
      for i in 1..10 loop
        v_n := floor(random() * 10)::int;
        if i = 1 and v_n = 0 then v_n := 1 + floor(random() * 9)::int; end if;
        v_out := v_out || v_n::text;
      end loop;
    when 'digits8' then
      for i in 1..8 loop
        v_n := floor(random() * 10)::int;
        if i = 1 and v_n = 0 then v_n := 1 + floor(random() * 9)::int; end if;
        v_out := v_out || v_n::text;
      end loop;
    when 'alnum8' then
      for i in 1..8 loop
        v_out := v_out || substr(c_alnum, 1 + floor(random() * 36)::int, 1);
      end loop;
    when 'hex32' then
      v_out := replace(gen_random_uuid()::text, '-', '');
    when 'uuid' then
      v_out := gen_random_uuid()::text;
    else
      v_out := replace(gen_random_uuid()::text, '-', '');
  end case;
  return v_out;
end $$;

revoke all on function public.qn_random_public_id(text) from public, anon;
grant execute on function public.qn_random_public_id(text) to authenticated;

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
    raise notice '已挂载 trg_open_accounts_fill_public_id';
  else
    raise notice 'open_accounts 无 public_id 列，跳过触发器';
  end if;
end $$;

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
      exit when not v_has_pid and v_fmt <> v_fmts[1];

      for v_attempt in 1..5 loop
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
            exit;
          exception
            when unique_violation then
              v_account := null; v_err := sqlerrm; v_state := sqlstate;
              exit;
            when check_violation then
              v_account := null; v_err := sqlerrm; v_state := sqlstate;
            when others then
              v_account := null; v_err := sqlerrm; v_state := sqlstate;
              exit;
          end;
        end loop;

        exit when v_account is not null;
        exit when v_state in ('23502', '22P02');   -- 非 public_id 格式问题，换格式无用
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
        'hint', 'open_accounts 的实际必填列/约束与预期不同，请执行 2026-12-17-open-account-public-id.sql 末尾的诊断语句'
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

revoke all on function public.submit_oauth_account_application(text, text, text) from public, anon;
grant execute on function public.submit_oauth_account_application(text, text, text) to authenticated;
revoke all on function public.review_oauth_account_application(uuid, boolean, text) from public, anon;
grant execute on function public.review_oauth_account_application(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';

-- ===== 2026-12-16-coords-reward.sql =====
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
