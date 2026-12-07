-- Create unexposed private schema for clip storage
create schema if not exists private;

revoke all on schema private from public;
revoke all on schema private from anon;
revoke all on schema private from authenticated;

create table if not exists private.clips (
  id bigint generated always as identity primary key,
  code text not null unique,
  title text not null default '',
  language text not null default 'plaintext',
  content text not null,
  burn_after_read boolean not null default false,
  views integer not null default 0,
  delete_token text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint clips_code_format check (code ~ '^[A-Z0-9]{4,16}$'),
  constraint clips_title_length check (char_length(title) <= 120),
  constraint clips_language_length check (char_length(language) between 1 and 40),
  constraint clips_content_length check (char_length(content) between 1 and 200000),
  constraint clips_views_non_negative check (views >= 0)
);

alter table private.clips enable row level security;

create index if not exists clips_expires_at_idx on private.clips (expires_at);

-- Helper to generate unambiguous 6-character uppercase codes (excludes 0/O/1/I/L)
create or replace function private.generate_clip_code(p_len integer default 6)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_bytes bytea;
  v_result text := '';
  v_idx integer;
  i integer;
begin
  v_bytes := extensions.gen_random_bytes(p_len);
  for i in 0 .. (p_len - 1) loop
    v_idx := (get_byte(v_bytes, i) % length(v_alphabet)) + 1;
    v_result := v_result || substr(v_alphabet, v_idx, 1);
  end loop;
  return v_result;
end;
$$;

revoke all on function private.generate_clip_code(integer) from public;

-- Create a temporary clip and return its code, expiry, and creator delete_token
create or replace function public.create_clip(
  p_content text,
  p_language text default 'plaintext',
  p_title text default '',
  p_ttl_minutes integer default 1440,
  p_burn_after_read boolean default false
)
returns table (
  code text,
  title text,
  language text,
  burn_after_read boolean,
  expires_at timestamptz,
  created_at timestamptz,
  delete_token text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_delete_token text;
  v_ttl integer;
  v_title text;
  v_language text;
  v_attempt integer := 0;
  v_row private.clips%rowtype;
begin
  if p_content is null or char_length(btrim(p_content)) = 0 then
    raise exception 'Content cannot be empty' using errcode = '22023';
  end if;

  if char_length(p_content) > 200000 then
    raise exception 'Content exceeds 200,000 character limit' using errcode = '22023';
  end if;

  v_ttl := greatest(5, least(coalesce(p_ttl_minutes, 1440), 43200));
  v_title := left(btrim(coalesce(p_title, '')), 120);
  v_language := left(coalesce(nullif(btrim(p_language), ''), 'plaintext'), 40);
  v_delete_token := encode(extensions.gen_random_bytes(16), 'hex');

  -- Opportunistic cleanup of expired clips
  delete from private.clips c where c.expires_at <= now();

  loop
    v_attempt := v_attempt + 1;
    v_code := private.generate_clip_code(6);

    begin
      insert into private.clips (
        code,
        title,
        language,
        content,
        burn_after_read,
        delete_token,
        expires_at
      )
      values (
        v_code,
        v_title,
        v_language,
        p_content,
        coalesce(p_burn_after_read, false),
        v_delete_token,
        now() + make_interval(mins => v_ttl)
      )
      returning * into v_row;

      exit;
    exception when unique_violation then
      if v_attempt >= 8 then
        raise exception 'Could not allocate unique clip code, please retry';
      end if;
    end;
  end loop;

  return query select
    v_row.code,
    v_row.title,
    v_row.language,
    v_row.burn_after_read,
    v_row.expires_at,
    v_row.created_at,
    v_row.delete_token;
end;
$$;

-- Retrieve a clip by exact code (increments views, burns if one-time)
create or replace function public.get_clip(p_code text)
returns table (
  code text,
  title text,
  language text,
  content text,
  burn_after_read boolean,
  views integer,
  expires_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_row private.clips%rowtype;
begin
  v_code := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));

  if char_length(v_code) < 4 or char_length(v_code) > 16 then
    return;
  end if;

  -- Purge if expired
  delete from private.clips c
  where c.code = v_code and c.expires_at <= now();

  update private.clips c
  set views = c.views + 1
  where c.code = v_code and c.expires_at > now()
  returning * into v_row;

  if not found then
    return;
  end if;

  if v_row.burn_after_read then
    delete from private.clips c where c.id = v_row.id;
  end if;

  return query select
    v_row.code,
    v_row.title,
    v_row.language,
    v_row.content,
    v_row.burn_after_read,
    v_row.views,
    v_row.expires_at,
    v_row.created_at;
end;
$$;

-- Allow creator with delete_token to delete a clip early
create or replace function public.delete_clip(p_code text, p_delete_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_deleted integer;
begin
  v_code := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));

  if char_length(v_code) < 4 or coalesce(p_delete_token, '') = '' then
    return false;
  end if;

  delete from private.clips c
  where c.code = v_code and c.delete_token = p_delete_token;

  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.create_clip(text, text, text, integer, boolean) from public;
revoke all on function public.get_clip(text) from public;
revoke all on function public.delete_clip(text, text) from public;

grant execute on function public.create_clip(text, text, text, integer, boolean) to anon, authenticated;
grant execute on function public.get_clip(text) to anon, authenticated;
grant execute on function public.delete_clip(text, text) to anon, authenticated;
