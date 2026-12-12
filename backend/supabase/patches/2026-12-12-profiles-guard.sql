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
