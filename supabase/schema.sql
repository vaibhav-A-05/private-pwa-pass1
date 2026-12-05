begin;

create table if not exists public.settings (
  id boolean primary key default true check (id),
  nickname text not null default 'Love' check (length(nickname) between 1 and 60),
  start_date date not null default '2024-02-14' check (start_date between '0001-01-01' and '9999-12-31'),
  welcome_text text not null default 'I made this little space for us.' check (length(welcome_text) <= 1000),
  her_passcode_hash text,
  admin_passcode_hash text,
  revision uuid not null default gen_random_uuid()
);
insert into public.settings (id) values (true) on conflict do nothing;

create table if not exists public.love_notes (
  id uuid primary key default gen_random_uuid(),
  message text not null check (length(message) between 1 and 2000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.pings (
  seq bigint generated always as identity primary key,
  id uuid not null unique,
  mood text not null check (mood in ('Need a hug', 'Thinking of you', 'Long day', 'Just because')),
  note_id uuid references public.love_notes on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.polaroids (
  id uuid primary key default gen_random_uuid(),
  front_caption text not null check (length(front_caption) <= 160),
  back_note text not null check (length(back_note) <= 2000),
  sort_order bigint not null,
  photo_path text not null unique
);
create index if not exists polaroids_order on public.polaroids (sort_order, id);

create table if not exists public.stations (
  id uuid primary key default gen_random_uuid(),
  frequency text not null check (length(frequency) between 1 and 20),
  title text not null check (length(title) between 1 and 120),
  companion_note text not null check (length(companion_note) <= 2000),
  audio_path text not null unique,
  audio_revision uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table if not exists public.auth_limits (
  scope text not null,
  window_start timestamptz not null,
  attempts integer not null default 1,
  primary key (scope, window_start)
);
create index if not exists auth_window on public.auth_limits (window_start);

-- Unclaimed uploads become eligible for cleanup after signed upload expiry plus a grace period.
-- Replaced/deleted files enter the same queue at once in the same transaction as the edit.
create table if not exists public.media_jobs (
  path text primary key,
  kind text check (kind in ('photo', 'audio')),
  mime text,
  size_bytes integer check (size_bytes between 1 and 15728640),
  due_at timestamptz not null,
  final_at timestamptz,
  claim_until timestamptz
);
create index if not exists media_jobs_due on public.media_jobs (due_at);

do $$ declare relation text;
begin
  foreach relation in array array['settings','love_notes','pings','polaroids','stations','auth_limits','media_jobs'] loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on public.%I from public, anon, authenticated', relation);
    execute format('grant select, insert, update, delete on public.%I to service_role', relation);
  end loop;
end $$;
grant usage, select on sequence public.pings_seq_seq to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('private-media', 'private-media', false, 15728640,
  array['image/webp','image/jpeg','audio/mpeg','audio/mp4','audio/wav'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.take_login_attempt(p_role text, p_client text)
returns boolean language plpgsql set search_path = '' as $$
declare
  boundary timestamptz := date_bin('15 minutes', now(), '2000-01-01'::timestamptz);
  count_now integer;
begin
  delete from public.auth_limits where window_start < boundary - interval '15 minutes';
  insert into public.auth_limits(scope, window_start) values (p_role || ':' || p_client, boundary)
    on conflict (scope, window_start) do update set attempts = public.auth_limits.attempts + 1
    where public.auth_limits.attempts < 10 returning attempts into count_now;
  if not found then return false; end if;
  insert into public.auth_limits(scope, window_start) values (p_role, boundary)
    on conflict (scope, window_start) do update set attempts = public.auth_limits.attempts + 1
    where public.auth_limits.attempts < 80 returning attempts into count_now;
  return found;
end $$;

create or replace function public.record_ping(p_id uuid, p_mood text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  previous uuid;
  chosen public.love_notes%rowtype;
  recorded public.pings%rowtype;
begin
  perform pg_advisory_xact_lock(241002);
  select * into recorded from public.pings where id = p_id;
  if found then
    select * into chosen from public.love_notes where id = recorded.note_id and active;
  else
    select note_id into previous from public.pings where note_id is not null order by seq desc limit 1;
    select * into chosen from public.love_notes where active
      order by (id is not distinct from previous), random() limit 1 for share;
    insert into public.pings(id, mood, note_id, created_at) values (p_id, p_mood, chosen.id, clock_timestamp());
  end if;
  return case when chosen.id is null then null else jsonb_build_object('id', chosen.id, 'message', chosen.message) end;
end $$;

create or replace function public.edit_media(p_kind text, p_op text, p_id uuid, p_fields jsonb, p_path text default null, p_claim timestamptz default null)
returns boolean language plpgsql set search_path = '' as $$
declare
  old_path text;
  neighbor uuid;
  neighbor_order bigint;
  current_order bigint;
begin
  perform pg_advisory_xact_lock(241004);
  if p_op <> 'create' then
    if p_kind = 'photo' then
      select photo_path, sort_order into old_path, current_order from public.polaroids where id = p_id;
    else
      select audio_path into old_path from public.stations where id = p_id;
    end if;
    if old_path is null then return false; end if;
  end if;
  if p_path is not null then
    delete from public.media_jobs where path = p_path and kind = p_kind and claim_until = p_claim and claim_until > now();
    if not found then return false; end if;
  end if;
  if p_op = 'create' and p_kind = 'photo' then
    insert into public.polaroids(id, front_caption, back_note, photo_path, sort_order)
      select p_id, p_fields->>'front_caption', p_fields->>'back_note', p_path, coalesce(max(sort_order), 0) + 1
      from public.polaroids;
  elsif p_op = 'create' then
    insert into public.stations(id, frequency, title, companion_note, audio_path)
      values (p_id, p_fields->>'frequency', p_fields->>'title', p_fields->>'companion_note', p_path);
  elsif p_op = 'edit' and p_kind = 'photo' then
    update public.polaroids set front_caption = p_fields->>'front_caption', back_note = p_fields->>'back_note'
      where id = p_id;
  elsif p_op = 'edit' then
    update public.stations set frequency = p_fields->>'frequency', title = p_fields->>'title',
      companion_note = p_fields->>'companion_note', audio_path = coalesce(p_path, audio_path),
      audio_revision = case when p_path is null then audio_revision else gen_random_uuid() end where id = p_id;
  elsif p_op = 'delete' then
    if p_kind = 'photo' then delete from public.polaroids where id = p_id;
    else delete from public.stations where id = p_id;
    end if;
  elsif p_op in ('up','down') and p_kind = 'photo' then
    if p_op = 'up' then
      select id, sort_order into neighbor, neighbor_order from public.polaroids
        where (sort_order, id) < (current_order, p_id) order by sort_order desc, id desc limit 1;
    else
      select id, sort_order into neighbor, neighbor_order from public.polaroids
        where (sort_order, id) > (current_order, p_id) order by sort_order, id limit 1;
    end if;
    if neighbor is not null then
      update public.polaroids set sort_order = case when id = p_id then neighbor_order else current_order end
        where id in (p_id, neighbor);
    end if;
  else
    raise exception 'Invalid media operation';
  end if;
  if old_path is not null and (p_op = 'delete' or p_path is not null) then
    insert into public.media_jobs(path, due_at, final_at) values (old_path, now(), now() + interval '135 minutes');
  end if;
  return true;
end $$;

revoke all on function public.take_login_attempt(text,text), public.record_ping(uuid,text),
  public.edit_media(text,text,uuid,jsonb,text,timestamptz) from public, anon, authenticated;
grant execute on function public.take_login_attempt(text,text), public.record_ping(uuid,text),
  public.edit_media(text,text,uuid,jsonb,text,timestamptz) to service_role;

-- Future Date Quest tab (add its handlers and grant service_role access when enabled):
-- create table public.date_quests (
--   id uuid primary key default gen_random_uuid(),
--   title text not null,
--   prompt text not null,
--   sort_order integer not null default 0
-- );
-- create index on public.date_quests (sort_order, id);
-- alter table public.date_quests enable row level security;
-- revoke all on public.date_quests from public, anon, authenticated;

commit;
