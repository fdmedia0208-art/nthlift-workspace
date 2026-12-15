-- Storage: a Google Drive-backed file area per client.
--
-- Files live in Google Drive (NthLift Storage / <Client> / …). These tables keep only metadata and
-- the Drive IDs that link the app to Drive. All writes go through the server (service role) after it
-- has checked the user's access, so signed-in users can only READ these tables, and only for the
-- clients they are allowed to see.

-- ---------------------------------------------------------------- permissions
insert into public.permissions (key, label, description, category) values
  ('storage.manage', 'Manage storage', 'Full access to every client''s Storage, and decide who can open each client''s files', 'Storage'),
  ('storage.view_all', 'View all storage', 'View, preview and download the files of every client in Storage', 'Storage')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_key)
select 'admin', 'storage.manage' where exists (select 1 from public.roles where id = 'admin')
on conflict do nothing;

-- ---------------------------------------------------------------- tables
create table public.storage_folders (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  parent_id uuid references public.storage_folders(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  drive_id text unique,                 -- Google Drive folder id (null only while it is being created)
  drive_name text,                      -- name last written to / read from Drive
  is_root boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  synced_at timestamptz,
  constraint storage_folder_root_shape check ((is_root and parent_id is null) or (not is_root and parent_id is not null))
);
-- exactly one root folder per client, and no two folders with the same name side by side
create unique index storage_folders_one_root on public.storage_folders (client_id) where is_root;
create unique index storage_folders_unique_name on public.storage_folders (parent_id, lower(name)) where parent_id is not null;
create index storage_folders_client_idx on public.storage_folders (client_id);
create index storage_folders_parent_idx on public.storage_folders (parent_id);

create table public.storage_files (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  folder_id uuid not null references public.storage_folders(id) on delete cascade,
  drive_id text not null unique,        -- Google Drive file id
  name text not null check (length(btrim(name)) between 1 and 255),
  mime_type text,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  md5 text,
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  modified_at timestamptz not null default now(),
  synced_at timestamptz
);
create index storage_files_folder_idx on public.storage_files (folder_id, lower(name));
create index storage_files_client_idx on public.storage_files (client_id, modified_at desc);
create index storage_files_uploader_idx on public.storage_files (uploaded_by);

-- who may open which client's storage (people with storage.manage / storage.view_all need no row)
create table public.storage_access (
  client_id uuid not null references public.clients(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  level text not null check (level in ('viewer', 'editor')),
  granted_by uuid references public.profiles(id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (client_id, profile_id)
);
create index storage_access_profile_idx on public.storage_access (profile_id);

-- audit trail: uploads, renames, moves, deletes, syncs
create table public.storage_activity (
  id bigint generated always as identity primary key,
  client_id uuid references public.clients(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  item_kind text check (item_kind in ('file', 'folder', 'client', 'access')),
  item_name text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index storage_activity_client_idx on public.storage_activity (client_id, created_at desc);

create trigger trg_storage_folders_touch before update on public.storage_folders
  for each row execute function public.touch_updated_at();

-- the client's name is the root folder's name (the Drive folder is renamed by the app; its id never changes)
create or replace function public.storage_client_renamed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.name is distinct from old.name then
    update public.storage_folders set name = left(btrim(new.name), 200) where client_id = new.id and is_root;
  end if;
  return new;
end $$;
revoke execute on function public.storage_client_renamed() from public, anon, authenticated;
create trigger trg_clients_storage_name after update of name on public.clients
  for each row execute function public.storage_client_renamed();

-- ---------------------------------------------------------------- access
-- 'manager' (storage.manage) > 'editor' > 'viewer' (grant or storage.view_all) > null.
-- Archived clients are visible to managers only; restoring the client restores everyone's access.
create or replace function public.storage_level(p_client uuid, p_user uuid default auth.uid())
returns text language sql stable security definer set search_path = public as $$
  select case
    -- signed-in people may only ask about themselves (the server, with no user, may ask about anyone)
    when auth.uid() is not null and p_user is distinct from auth.uid() then null
    when not exists (select 1 from public.profiles where id = p_user and is_active) then null
    when public.user_has_permission(p_user, 'storage.manage') then 'manager'
    when not exists (select 1 from public.clients where id = p_client and is_active) then null
    when exists (select 1 from public.storage_access where client_id = p_client and profile_id = p_user and level = 'editor') then 'editor'
    when public.user_has_permission(p_user, 'storage.view_all')
      or exists (select 1 from public.storage_access where client_id = p_client and profile_id = p_user) then 'viewer'
    else null end;
$$;

create or replace function public.storage_can(p_client uuid, p_need text, p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (case public.storage_level(p_client, p_user) when 'manager' then 3 when 'editor' then 2 when 'viewer' then 1 else 0 end)
    >= (case p_need when 'manager' then 3 when 'editor' then 2 else 1 end), false);
$$;

alter table public.storage_folders enable row level security;
alter table public.storage_files enable row level security;
alter table public.storage_access enable row level security;
alter table public.storage_activity enable row level security;

create policy storage_folders_read on public.storage_folders for select to authenticated
  using (public.storage_can(client_id, 'viewer'));
create policy storage_files_read on public.storage_files for select to authenticated
  using (public.storage_can(client_id, 'viewer'));
create policy storage_access_read on public.storage_access for select to authenticated
  using (profile_id = auth.uid() or public.storage_can(client_id, 'manager'));
create policy storage_activity_read on public.storage_activity for select to authenticated
  using (public.storage_can(client_id, 'viewer'));

-- read-only for signed-in users; the server writes with the service role after its own checks
revoke all on public.storage_folders, public.storage_files, public.storage_access, public.storage_activity from anon, authenticated;
grant select on public.storage_folders, public.storage_files, public.storage_access, public.storage_activity to authenticated;

-- ---------------------------------------------------------------- read helpers
-- One row per client the user may open, with totals for the Storage dashboard.
create or replace function public.storage_client_stats()
returns table (client_id uuid, name text, logo_url text, is_active boolean, level text, root_id uuid,
               files bigint, folders bigint, bytes bigint, last_modified timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.logo_url, c.is_active, lv.level, r.id,
         coalesce(f.n, 0), coalesce(d.n, 0), coalesce(f.bytes, 0),
         greatest(f.last, d.last, r.created_at)
    from public.clients c
    cross join lateral (select public.storage_level(c.id) as level) lv
    left join public.storage_folders r on r.client_id = c.id and r.is_root
    left join lateral (select count(*) n, sum(size_bytes)::bigint bytes, max(modified_at) last
                         from public.storage_files x where x.client_id = c.id) f on true
    left join lateral (select count(*) n, max(updated_at) last
                         from public.storage_folders x where x.client_id = c.id and not x.is_root) d on true
   where lv.level is not null
   order by c.is_active desc, lower(c.name);
$$;

-- "Client / Folder / Sub-folder" for a folder (empty when the user may not see it)
create or replace function public.storage_folder_path(p_folder uuid)
returns text language sql stable security definer set search_path = public as $$
  with recursive up as (
    select id, parent_id, name, 0 as depth from public.storage_folders where id = p_folder
    union all
    select f.id, f.parent_id, f.name, up.depth + 1 from public.storage_folders f join up on f.id = up.parent_id where up.depth < 64
  )
  select case when public.storage_can((select client_id from public.storage_folders where id = p_folder), 'viewer')
              then (select string_agg(name, ' / ' order by depth desc) from up) end;
$$;

revoke execute on function public.storage_level(uuid, uuid), public.storage_can(uuid, text, uuid),
  public.storage_client_stats(), public.storage_folder_path(uuid) from public, anon;
grant execute on function public.storage_level(uuid, uuid), public.storage_can(uuid, text, uuid),
  public.storage_client_stats(), public.storage_folder_path(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------- server-only helpers
-- Moves a folder (and everything in it) under another folder; follows it if it changed client.
create or replace function public.storage_move_folder(p_folder uuid, p_parent uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_client uuid;
begin
  select client_id into v_client from public.storage_folders where id = p_parent;
  if v_client is null then raise exception 'The destination folder no longer exists'; end if;
  if exists (
    with recursive down as (
      select id from public.storage_folders where id = p_folder
      union all select f.id from public.storage_folders f join down on f.parent_id = down.id)
    select 1 from down where id = p_parent) then
    raise exception 'A folder cannot be moved into itself';
  end if;
  update public.storage_folders set parent_id = p_parent where id = p_folder and not is_root;
  with recursive down as (
    select id from public.storage_folders where id = p_folder
    union all select f.id from public.storage_folders f join down on f.parent_id = down.id)
  update public.storage_folders set client_id = v_client where id in (select id from down) and client_id <> v_client;
  with recursive down as (
    select id from public.storage_folders where id = p_folder
    union all select f.id from public.storage_folders f join down on f.parent_id = down.id)
  update public.storage_files set client_id = v_client where folder_id in (select id from down) and client_id <> v_client;
end $$;
revoke execute on function public.storage_move_folder(uuid, uuid) from public, anon, authenticated;
grant execute on function public.storage_move_folder(uuid, uuid) to service_role;
