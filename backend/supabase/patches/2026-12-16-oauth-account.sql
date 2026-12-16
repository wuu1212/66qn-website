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
-- 说明：open_accounts 为早期既有表，其 status 取值与 id/created_at 的默认值形态不固定。
--       这里用「两种 INSERT 形态 × 若干候选状态值」做容错尝试；
--       任何内部异常都转为 jsonb 返回，避免前端只拿到一条被归一化的「操作失败」。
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
  v_app        public.oauth_account_applications%rowtype;
  v_status     text;
  v_note       text := nullif(btrim(coalesce(p_note, '')), '');
  v_account    uuid;
  v_try        text;
  v_shape      text;
  v_err        text := null;
  v_state      text := null;
  v_candidates text[] := array['active', 'enabled', 'normal', 'approved', 'ok', 'on'];
  -- 形态 1：显式写入 id / created_at（表无默认值时可用）
  -- 形态 2：交给表默认值（id / created_at 为 identity、生成列或带默认值时可用）
  v_shapes     text[] := array[
    'insert into public.open_accounts (id, name, status, can_get_info, can_get_power, can_checkin, can_add_power, can_deduct_power, created_at) values (gen_random_uuid(), $1, $2, false, false, false, false, false, now()) returning id',
    'insert into public.open_accounts (name, status, can_get_info, can_get_power, can_checkin, can_add_power, can_deduct_power) values ($1, $2, false, false, false, false, false) returning id'
  ];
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
    foreach v_shape in array v_shapes loop
      foreach v_try in array v_candidates loop
        begin
          execute v_shape into v_account using v_app.app_name, v_try;
          exit;                                   -- 插入成功
        exception when others then
          v_account := null;
          v_err     := sqlerrm;
          v_state   := sqlstate;
          if sqlstate <> '23514' then
            exit;                                 -- 非状态取值问题，换下一种形态
          end if;
        end;
      end loop;
      exit when v_account is not null;
    end loop;

    if v_account is null then
      return jsonb_build_object(
        'ok', false,
        'error', coalesce(v_err, '创建开放账号失败'),
        'sqlstate', coalesce(v_state, '')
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
    'open_account_id', v_account
  );
end $$;

revoke all on function public.submit_oauth_account_application(text, text, text) from public, anon;
grant execute on function public.submit_oauth_account_application(text, text, text) to authenticated;
revoke all on function public.review_oauth_account_application(uuid, boolean, text) from public, anon;
grant execute on function public.review_oauth_account_application(uuid, boolean, text) to authenticated;

-- 管理员可直插 open_accounts：作为审批 RPC 不可用时的前端兜底通道
alter table public.open_accounts enable row level security;
drop policy if exists "open_accounts_admin_insert" on public.open_accounts;
create policy "open_accounts_admin_insert" on public.open_accounts
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists "open_accounts_admin_select" on public.open_accounts;
create policy "open_accounts_admin_select" on public.open_accounts
  for select to authenticated
  using (public.is_admin());

notify pgrst, 'reload schema';

-- ============================================================
-- 自检：执行后查看下方 Messages/Notices，确认 open_accounts 的
--       真实列、检查约束与触发器（用于排查审批失败原因）
-- ============================================================
do $$
declare
  v_cols  text;
  v_cons  text;
  v_trg   text;
begin
  select string_agg(column_name || ':' || data_type, ', ' order by ordinal_position)
    into v_cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'open_accounts';

  select string_agg(conname || ' => ' || pg_get_constraintdef(oid), ' | ')
    into v_cons
  from pg_constraint
  where conrelid = 'public.open_accounts'::regclass;

  select string_agg(tgname || ' (' || pg_get_triggerdef(oid) || ')', ' | ')
    into v_trg
  from pg_trigger
  where tgrelid = 'public.open_accounts'::regclass and not tgisinternal;

  raise notice 'open_accounts 列: %', coalesce(v_cols, '(空)');
  raise notice 'open_accounts 约束: %', coalesce(v_cons, '(无)');
  raise notice 'open_accounts 触发器: %', coalesce(v_trg, '(无)');
end $$;
