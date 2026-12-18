-- ============================================================
-- 2026-12-18 · 开放平台账号（open_accounts）管理员可维护
--
-- 背景：
--   审批通过后由 review_oauth_account_application() 创建的开放账号，
--   所有 can_* 权限位默认 false，只能调用 ping。文档写「联系管理员开通」，
--   但 open_accounts 只有 insert / select 策略，管理员无法通过后台修改，
--   等于权限位只能手写 SQL。
--
-- 本补丁做两件事：
--   1) 补 open_accounts 的管理员 update 策略（逐项开关权限位、启用/停用）
--   2) 给 public_id 加唯一索引（若尚无），避免生成的 p_uid 重复
--
-- 不做的事：
--   * 不开放 delete 策略——账号删除需人工确认，避免误删导致流水无法追溯
--   * 不修改 status 的取值约束——既有表可能已有 check，改约束风险高于收益
--
-- 幂等，可整段重复执行。请在 Supabase SQL Editor 中运行。
-- 执行后请查看 Messages/Notices。
-- ============================================================

alter table public.open_accounts enable row level security;

-- ---------- 1. 管理员 update 策略 ----------
drop policy if exists "open_accounts_admin_update" on public.open_accounts;
create policy "open_accounts_admin_update" on public.open_accounts
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------- 2. public_id 唯一索引 ----------
-- 若表中已有重复值会失败，这里降级为 notice 而不中断整个补丁
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'open_accounts' and column_name = 'public_id'
  ) then
    begin
      create unique index if not exists uq_open_accounts_public_id
        on public.open_accounts (public_id) where public_id is not null;
      raise notice '已确保 public_id 唯一索引 uq_open_accounts_public_id';
    exception when others then
      raise notice '跳过 public_id 唯一索引（%）：%', sqlstate, sqlerrm;
    end;
  else
    raise notice 'open_accounts 无 public_id 列，跳过唯一索引';
  end if;
end $$;

notify pgrst, 'reload schema';

-- ============================================================
-- 诊断：执行后查看 Messages/Notices
-- ============================================================
do $$
declare
  v_pol   text;
  v_cnt   bigint;
  v_status text;
begin
  -- 注意：pg_policies 是视图，列名为 policyname；polname 属于系统表 pg_policy
  select string_agg(policyname || ':' || cmd, ', ')
    into v_pol
  from pg_policies
  where schemaname = 'public' and tablename = 'open_accounts';
  raise notice 'open_accounts 现有策略: %', coalesce(v_pol, '(无)');

  execute 'select count(*) from public.open_accounts' into v_cnt;
  raise notice 'open_accounts 现有账号数: %', v_cnt;

  -- status 可能是 text / enum / 数值，统一转 text 再聚合，避免 string_agg 类型报错
  execute 'select string_agg(distinct status::text, '', '') from public.open_accounts'
    into v_status;
  raise notice '已出现的 status 取值: %', coalesce(v_status, '(表为空)');
end $$;
