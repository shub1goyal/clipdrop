-- Single-PIN Vault + Private Storage Bucket
drop function if exists public.create_clip(text, text, text, integer, boolean);
drop function if exists public.get_clip(text);
drop function if exists public.delete_clip(text, text);
drop table if exists private.clips;

insert into storage.buckets (id, name, public, file_size_limit)
values ('clipdrop-files', 'clipdrop-files', false, 52428800)
on conflict (id) do update
set public = false,
    file_size_limit = 52428800;

create table if not exists private.vault_config (
  id smallint primary key default 1 check (id = 1),
  pin_hash text not null,
  pin_version integer not null default 1,
  token_secret text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table private.vault_config enable row level security;

create table if not exists private.vault_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('text', 'file')),
  title text not null default '' check (char_length(title) <= 160),
  language text not null default 'plaintext' check (char_length(language) between 1 and 40),
  content text not null default '' check (char_length(content) <= 200000),
  file_path text,
  file_name text,
  mime_type text,
  file_size bigint check (file_size is null or file_size >= 0),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

alter table private.vault_items enable row level security;

create index if not exists vault_items_created_at_idx on private.vault_items (created_at desc);
create index if not exists vault_items_expires_at_idx on private.vault_items (expires_at) where expires_at is not null;

create or replace function public.vault_status()
returns table (
  initialized boolean,
  locked_until timestamptz,
  failed_attempts integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cfg private.vault_config%rowtype;
begin
  select * into v_cfg from private.vault_config where id = 1;
  if not found then
    return query select false, null::timestamptz, 0;
    return;
  end if;

  if v_cfg.locked_until is not null and v_cfg.locked_until <= now() then
    update private.vault_config
    set locked_until = null, failed_attempts = 0
    where id = 1
    returning * into v_cfg;
  end if;

  return query select true, v_cfg.locked_until, v_cfg.failed_attempts;
end;
$$;

create or replace function public.vault_setup_pin(p_pin text)
returns table (
  pin_version integer,
  token_secret text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pin text := btrim(coalesce(p_pin, ''));
  v_cfg private.vault_config%rowtype;
begin
  if char_length(v_pin) < 4 or char_length(v_pin) > 64 then
    raise exception 'PIN must be between 4 and 64 characters' using errcode = '22023';
  end if;

  if exists (select 1 from private.vault_config where id = 1) then
    raise exception 'Vault PIN is already configured' using errcode = '23505';
  end if;

  insert into private.vault_config (id, pin_hash, pin_version, token_secret)
  values (
    1,
    extensions.crypt(v_pin, extensions.gen_salt('bf', 10)),
    1,
    encode(extensions.gen_random_bytes(32), 'hex')
  )
  returning * into v_cfg;

  return query select v_cfg.pin_version, v_cfg.token_secret;
end;
$$;

create or replace function public.vault_verify_pin(p_pin text)
returns table (
  ok boolean,
  pin_version integer,
  token_secret text,
  locked_until timestamptz,
  remaining_attempts integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pin text := btrim(coalesce(p_pin, ''));
  v_cfg private.vault_config%rowtype;
  v_attempts integer;
begin
  select * into v_cfg from private.vault_config where id = 1 for update;
  if not found then
    raise exception 'Vault PIN is not configured yet' using errcode = 'P0002';
  end if;

  if v_cfg.locked_until is not null and v_cfg.locked_until > now() then
    return query select false, 0, ''::text, v_cfg.locked_until, 0;
    return;
  end if;

  if v_cfg.locked_until is not null and v_cfg.locked_until <= now() then
    v_cfg.failed_attempts := 0;
    v_cfg.locked_until := null;
  end if;

  if extensions.crypt(v_pin, v_cfg.pin_hash) = v_cfg.pin_hash then
    update private.vault_config
    set failed_attempts = 0, locked_until = null
    where id = 1;

    return query select true, v_cfg.pin_version, v_cfg.token_secret, null::timestamptz, 5;
    return;
  end if;

  v_attempts := v_cfg.failed_attempts + 1;
  if v_attempts >= 5 then
    update private.vault_config
    set failed_attempts = v_attempts,
        locked_until = now() + interval '15 minutes'
    where id = 1
    returning * into v_cfg;

    return query select false, 0, ''::text, v_cfg.locked_until, 0;
    return;
  end if;

  update private.vault_config
  set failed_attempts = v_attempts
  where id = 1;

  return query select false, 0, ''::text, null::timestamptz, (5 - v_attempts);
end;
$$;

create or replace function public.vault_get_auth_state()
returns table (
  pin_version integer,
  token_secret text
)
language sql
security definer
set search_path = ''
as $$
  select vc.pin_version, vc.token_secret
  from private.vault_config vc
  where vc.id = 1;
$$;

create or replace function public.vault_change_pin(p_current_pin text, p_new_pin text)
returns table (
  ok boolean,
  pin_version integer,
  token_secret text,
  locked_until timestamptz,
  remaining_attempts integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new_pin text := btrim(coalesce(p_new_pin, ''));
  v_verify record;
  v_cfg private.vault_config%rowtype;
begin
  if char_length(v_new_pin) < 4 or char_length(v_new_pin) > 64 then
    raise exception 'New PIN must be between 4 and 64 characters' using errcode = '22023';
  end if;

  select * into v_verify from public.vault_verify_pin(p_current_pin);
  if not v_verify.ok then
    return query select false, 0, ''::text, v_verify.locked_until, v_verify.remaining_attempts;
    return;
  end if;

  update private.vault_config
  set pin_hash = extensions.crypt(v_new_pin, extensions.gen_salt('bf', 10)),
      pin_version = private.vault_config.pin_version + 1,
      token_secret = encode(extensions.gen_random_bytes(32), 'hex'),
      failed_attempts = 0,
      locked_until = null,
      updated_at = now()
  where id = 1
  returning * into v_cfg;

  return query select true, v_cfg.pin_version, v_cfg.token_secret, null::timestamptz, 5;
end;
$$;

create or replace function public.vault_purge_expired()
returns table (file_path text)
language sql
security definer
set search_path = ''
as $$
  delete from private.vault_items
  where expires_at is not null and expires_at <= now()
  returning vault_items.file_path;
$$;

create or replace function public.vault_list_items()
returns table (
  id uuid,
  kind text,
  title text,
  language text,
  content text,
  file_path text,
  file_name text,
  mime_type text,
  file_size bigint,
  expires_at timestamptz,
  created_at timestamptz
)
language sql
security definer
set search_path = ''
as $$
  select
    vi.id,
    vi.kind,
    vi.title,
    vi.language,
    vi.content,
    vi.file_path,
    vi.file_name,
    vi.mime_type,
    vi.file_size,
    vi.expires_at,
    vi.created_at
  from private.vault_items vi
  where vi.expires_at is null or vi.expires_at > now()
  order by vi.created_at desc
  limit 200;
$$;

create or replace function public.vault_create_item(
  p_kind text,
  p_title text default '',
  p_language text default 'plaintext',
  p_content text default '',
  p_file_path text default null,
  p_file_name text default null,
  p_mime_type text default null,
  p_file_size bigint default null,
  p_ttl_minutes integer default 1440
)
returns table (
  id uuid,
  kind text,
  title text,
  language text,
  content text,
  file_path text,
  file_name text,
  mime_type text,
  file_size bigint,
  expires_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expires_at timestamptz;
  v_row private.vault_items%rowtype;
begin
  if p_kind not in ('text', 'file') then
    raise exception 'Invalid item kind' using errcode = '22023';
  end if;

  if p_kind = 'text' and char_length(btrim(coalesce(p_content, ''))) = 0 then
    raise exception 'Text content cannot be empty' using errcode = '22023';
  end if;

  if p_kind = 'file' and coalesce(p_file_path, '') = '' then
    raise exception 'File path is required' using errcode = '22023';
  end if;

  if p_ttl_minutes is null or p_ttl_minutes <= 0 then
    v_expires_at := null;
  else
    v_expires_at := now() + make_interval(mins => greatest(5, least(p_ttl_minutes, 43200)));
  end if;

  insert into private.vault_items (
    kind,
    title,
    language,
    content,
    file_path,
    file_name,
    mime_type,
    file_size,
    expires_at
  )
  values (
    p_kind,
    left(btrim(coalesce(p_title, '')), 160),
    left(coalesce(nullif(btrim(p_language), ''), 'plaintext'), 40),
    coalesce(p_content, ''),
    p_file_path,
    left(coalesce(p_file_name, ''), 255),
    left(coalesce(p_mime_type, ''), 120),
    p_file_size,
    v_expires_at
  )
  returning * into v_row;

  return query select
    v_row.id,
    v_row.kind,
    v_row.title,
    v_row.language,
    v_row.content,
    v_row.file_path,
    v_row.file_name,
    v_row.mime_type,
    v_row.file_size,
    v_row.expires_at,
    v_row.created_at;
end;
$$;

create or replace function public.vault_get_item(p_id uuid)
returns table (
  id uuid,
  kind text,
  title text,
  language text,
  content text,
  file_path text,
  file_name text,
  mime_type text,
  file_size bigint,
  expires_at timestamptz,
  created_at timestamptz
)
language sql
security definer
set search_path = ''
as $$
  select
    vi.id,
    vi.kind,
    vi.title,
    vi.language,
    vi.content,
    vi.file_path,
    vi.file_name,
    vi.mime_type,
    vi.file_size,
    vi.expires_at,
    vi.created_at
  from private.vault_items vi
  where vi.id = p_id
    and (vi.expires_at is null or vi.expires_at > now());
$$;

create or replace function public.vault_delete_item(p_id uuid)
returns table (file_path text)
language sql
security definer
set search_path = ''
as $$
  delete from private.vault_items
  where id = p_id
  returning vault_items.file_path;
$$;

create or replace function public.vault_clear_all()
returns table (file_path text)
language sql
security definer
set search_path = ''
as $$
  delete from private.vault_items
  where id is not null
  returning vault_items.file_path;
$$;

revoke all on function public.vault_status() from public, anon, authenticated;
revoke all on function public.vault_setup_pin(text) from public, anon, authenticated;
revoke all on function public.vault_verify_pin(text) from public, anon, authenticated;
revoke all on function public.vault_get_auth_state() from public, anon, authenticated;
revoke all on function public.vault_change_pin(text, text) from public, anon, authenticated;
revoke all on function public.vault_purge_expired() from public, anon, authenticated;
revoke all on function public.vault_list_items() from public, anon, authenticated;
revoke all on function public.vault_create_item(text, text, text, text, text, text, text, bigint, integer) from public, anon, authenticated;
revoke all on function public.vault_get_item(uuid) from public, anon, authenticated;
revoke all on function public.vault_delete_item(uuid) from public, anon, authenticated;
revoke all on function public.vault_clear_all() from public, anon, authenticated;

grant execute on function public.vault_status() to service_role;
grant execute on function public.vault_setup_pin(text) to service_role;
grant execute on function public.vault_verify_pin(text) to service_role;
grant execute on function public.vault_get_auth_state() to service_role;
grant execute on function public.vault_change_pin(text, text) to service_role;
grant execute on function public.vault_purge_expired() to service_role;
grant execute on function public.vault_list_items() to service_role;
grant execute on function public.vault_create_item(text, text, text, text, text, text, text, bigint, integer) to service_role;
grant execute on function public.vault_get_item(uuid) to service_role;
grant execute on function public.vault_delete_item(uuid) to service_role;
grant execute on function public.vault_clear_all() to service_role;
