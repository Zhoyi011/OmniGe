-- supabase/migrations/20261227_changelogs_sync.sql
-- 万物阁更新日志表（支持 AI 美化中文内容、严格脱敏无仓库地址、幂等去重与 RLS 保护）

create table if not exists public.changelogs (
  id uuid primary key default gen_random_uuid(),
  type text not null default 'release',
  title text not null,
  content text not null default '',
  bullets jsonb not null default '[]'::jsonb,
  commit_type text not null default 'improve',
  version text,
  source text not null default 'auto',
  ai_polished boolean not null default false,
  dedup_key text,
  discord_synced_at timestamptz,
  author text not null default '万物阁团队',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 兼容旧版表结构：幂等补充缺失字段
alter table public.changelogs add column if not exists bullets jsonb not null default '[]'::jsonb;
alter table public.changelogs add column if not exists commit_type text not null default 'improve';
alter table public.changelogs add column if not exists version text;
alter table public.changelogs add column if not exists source text not null default 'auto';
alter table public.changelogs add column if not exists ai_polished boolean not null default false;
alter table public.changelogs add column if not exists dedup_key text;
alter table public.changelogs add column if not exists discord_synced_at timestamptz;
alter table public.changelogs add column if not exists author text not null default '万物阁团队';
alter table public.changelogs add column if not exists updated_at timestamptz not null default now();

-- 若旧表存在 sha / url 且设置了非空约束，放宽约束以允许脱敏写入
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'changelogs' and column_name = 'sha'
  ) then
    execute 'alter table public.changelogs alter column sha drop not null';
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'changelogs' and column_name = 'url'
  ) then
    execute 'alter table public.changelogs alter column url drop not null';
  end if;
end $$;

create index if not exists idx_changelogs_created_at_desc
  on public.changelogs (created_at desc);

create unique index if not exists idx_changelogs_dedup_key_unique
  on public.changelogs (dedup_key)
  where dedup_key is not null and btrim(dedup_key) <> '';

-- 自动维护 updated_at
create or replace function public.fn_changelogs_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_changelogs_touch_updated_at on public.changelogs;
create trigger trg_changelogs_touch_updated_at
  before update on public.changelogs
  for each row execute function public.fn_changelogs_touch_updated_at();

-- 启用 RLS：所有人可读取公开更新日志；仅管理员可直接增改删（Edge Function 使用 service_role 写入）
alter table public.changelogs enable row level security;

drop policy if exists changelogs_select_all on public.changelogs;
create policy changelogs_select_all
  on public.changelogs for select
  to anon, authenticated
  using (true);

drop policy if exists changelogs_insert_admin on public.changelogs;
create policy changelogs_insert_admin
  on public.changelogs for insert
  to authenticated
  with check (public.is_app_admin(auth.uid()));

drop policy if exists changelogs_update_admin on public.changelogs;
create policy changelogs_update_admin
  on public.changelogs for update
  to authenticated
  using (public.is_app_admin(auth.uid()))
  with check (public.is_app_admin(auth.uid()));

drop policy if exists changelogs_delete_admin on public.changelogs;
create policy changelogs_delete_admin
  on public.changelogs for delete
  to authenticated
  using (public.is_app_admin(auth.uid()));
