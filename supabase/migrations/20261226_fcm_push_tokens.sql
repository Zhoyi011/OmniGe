-- supabase/migrations/20261226_fcm_push_tokens.sql
-- FCM 原生推送设备 Token 存储表、严格 RLS 策略与防串号安全绑定 RPC

create table if not exists public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null check (char_length(btrim(token)) > 0 and char_length(token) <= 4096),
  platform text not null default 'android' check (platform in ('android', 'ios', 'web')),
  device_id text not null default '' check (char_length(device_id) <= 200),
  app_version text not null default '' check (char_length(app_version) <= 64),
  is_active boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, token)
);

-- 服务端按目标 user_id 快速检索有效推送 Token
create index if not exists idx_push_tokens_user_active
  on public.push_tokens (user_id, platform)
  where is_active = true;

-- 失效 Token 自动清理与切换账号解绑检索索引
create index if not exists idx_push_tokens_token
  on public.push_tokens (token);

create index if not exists idx_push_tokens_user_device
  on public.push_tokens (user_id, device_id)
  where device_id <> '';

-- 自动维护 updated_at
create or replace function public.fn_push_tokens_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_push_tokens_touch_updated_at on public.push_tokens;
create trigger trg_push_tokens_touch_updated_at
  before update on public.push_tokens
  for each row execute function public.fn_push_tokens_touch_updated_at();

-- 启用严格 RLS：仅允许用户查看、写入、更新、删除自己账号名下的 Token
alter table public.push_tokens enable row level security;

drop policy if exists push_tokens_select_own on public.push_tokens;
create policy push_tokens_select_own
  on public.push_tokens for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists push_tokens_insert_own on public.push_tokens;
create policy push_tokens_insert_own
  on public.push_tokens for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists push_tokens_update_own on public.push_tokens;
create policy push_tokens_update_own
  on public.push_tokens for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists push_tokens_delete_own on public.push_tokens;
create policy push_tokens_delete_own
  on public.push_tokens for delete
  to authenticated
  using (auth.uid() = user_id);

-- 安全绑定 RPC：登录或刷新 Token 时自动解除该 Token 在其他旧账号下的残余绑定，防止同设备切号串推
create or replace function public.rpc_register_push_token(
  p_token text,
  p_platform text default 'android',
  p_device_id text default '',
  p_app_version text default ''
)
returns public.push_tokens
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := btrim(coalesce(p_token, ''));
  v_platform text := lower(btrim(coalesce(p_platform, 'android')));
  v_device_id text := btrim(coalesce(p_device_id, ''));
  v_app_version text := btrim(coalesce(p_app_version, ''));
  v_row public.push_tokens;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if v_token = '' or char_length(v_token) > 4096 then
    raise exception 'Invalid push token' using errcode = '22023';
  end if;

  if v_platform not in ('android', 'ios', 'web') then
    v_platform := 'android';
  end if;

  -- 若同设备或同 Token 之前绑定在旧账号上（例如离线登出未能清理），立即解除旧绑定
  delete from public.push_tokens
  where token = v_token
    and user_id <> v_uid;

  if v_device_id <> '' then
    delete from public.push_tokens
    where device_id = v_device_id
      and platform = v_platform
      and user_id <> v_uid;
  end if;

  insert into public.push_tokens (
    user_id,
    token,
    platform,
    device_id,
    app_version,
    is_active,
    last_seen_at
  )
  values (
    v_uid,
    v_token,
    v_platform,
    left(v_device_id, 200),
    left(v_app_version, 64),
    true,
    now()
  )
  on conflict (user_id, token) do update set
    platform = excluded.platform,
    device_id = case when excluded.device_id <> '' then excluded.device_id else public.push_tokens.device_id end,
    app_version = case when excluded.app_version <> '' then excluded.app_version else public.push_tokens.app_version end,
    is_active = true,
    last_seen_at = now(),
    updated_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.rpc_register_push_token(text, text, text, text) from public, anon;
grant execute on function public.rpc_register_push_token(text, text, text, text) to authenticated;

-- 安全解绑 RPC：退出登录或切换账号前解绑当前设备 Token
create or replace function public.rpc_unregister_push_token(
  p_token text default '',
  p_device_id text default ''
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := btrim(coalesce(p_token, ''));
  v_device_id text := btrim(coalesce(p_device_id, ''));
  v_deleted integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if v_token = '' and v_device_id = '' then
    return 0;
  end if;

  delete from public.push_tokens
  where user_id = v_uid
    and (
      (v_token <> '' and token = v_token)
      or (v_device_id <> '' and device_id = v_device_id)
    );

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.rpc_unregister_push_token(text, text) from public, anon;
grant execute on function public.rpc_unregister_push_token(text, text) to authenticated;
