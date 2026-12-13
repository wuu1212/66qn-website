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
