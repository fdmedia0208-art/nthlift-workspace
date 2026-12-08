-- =====================================================================
-- NthLift Workspace — Team Chat
-- Channels (public or private), direct messages, live messages,
-- unread tracking, @mentions and file sharing.
-- Reads go through row-level security; every write goes through the
-- SECURITY DEFINER functions below, which check membership.
-- =====================================================================

create table public.chat_channels (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('channel', 'dm')),
  name text,
  description text check (char_length(description) <= 500),
  is_private boolean not null default false,
  is_default boolean not null default false,       -- everyone joins automatically (#general)
  dm_key text unique,                              -- '<smaller uuid>:<larger uuid>' for direct messages
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz,
  archived_at timestamptz,
  constraint chat_channels_shape check (
    (kind = 'channel' and name is not null and dm_key is null) or
    (kind = 'dm' and dm_key is not null and not is_default)
  )
);
create unique index chat_channels_name_key on public.chat_channels (lower(name))
  where kind = 'channel' and archived_at is null;

create table public.chat_members (
  channel_id uuid not null references public.chat_channels(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  is_admin boolean not null default false,
  muted boolean not null default false,
  last_read_at timestamptz not null default now(),
  viewing_at timestamptz,                          -- heartbeat while the conversation is open
  joined_at timestamptz not null default now(),
  primary key (channel_id, profile_id)
);
create index chat_members_profile_idx on public.chat_members (profile_id);

create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.chat_channels(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  body text not null default '' check (char_length(body) <= 8000),
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  mentions uuid[] not null default '{}',
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint chat_messages_not_empty check (
    deleted_at is not null or char_length(btrim(body)) > 0 or jsonb_array_length(attachments) > 0
  )
);
create index chat_messages_channel_idx on public.chat_messages (channel_id, created_at desc);

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function public.is_chat_member(p_channel uuid, p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.chat_members where channel_id = p_channel and profile_id = p_user);
$$;

create or replace function public.can_manage_chat_channel(p_channel uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_permission('users.manage')
      or exists (select 1 from public.chat_members
                 where channel_id = p_channel and profile_id = auth.uid() and is_admin);
$$;

create or replace function public.chat_require_user()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Please sign in again' using errcode = '42501';
  end if;
end $$;

-- "Social Media Team!" -> "social-media-team"
create or replace function public.chat_slug(p_name text)
returns text language sql immutable as $$
  select left(trim(both '-' from regexp_replace(regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9؀-ۿ]+', '-', 'g'), '-+', '-', 'g')), 40);
$$;

-- In-app + phone notification for chat. Skips: own actions, inactive people, people who
-- turned the type off, muted channels (except @mentions), people who are looking at
-- the conversation right now, and repeats while an earlier one is still unread.
create or replace function public.chat_notify(
  p_recipient uuid, p_channel uuid, p_type text, p_title text, p_body text, p_actor uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_prefs jsonb;
  v_active boolean;
  v_member record;
  v_link text := '/chat/' || p_channel;
begin
  if p_recipient is null or p_recipient = p_actor then return; end if;
  select notification_prefs, is_active into v_prefs, v_active from public.profiles where id = p_recipient;
  if not found or not v_active then return; end if;
  if coalesce((v_prefs->'types'->>p_type)::boolean, true) = false then return; end if;
  select muted, viewing_at into v_member from public.chat_members
   where channel_id = p_channel and profile_id = p_recipient;
  if not found then return; end if;
  if v_member.muted and p_type <> 'chat.mention' then return; end if;
  if v_member.viewing_at > now() - interval '25 seconds' then return; end if;   -- has the chat open
  if exists (select 1 from public.notifications
             where recipient_id = p_recipient and link = v_link and type = p_type and read_at is null) then
    return;
  end if;
  insert into public.notifications (recipient_id, actor_id, type, title, body, link)
  values (p_recipient, p_actor, p_type, p_title, p_body, v_link);
end $$;

-- ---------------------------------------------------------------------
-- Channels & direct messages
-- ---------------------------------------------------------------------
create or replace function public.chat_create_channel(
  p_name text, p_description text default null, p_is_private boolean default false, p_members uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_name text := public.chat_slug(p_name);
  v_id uuid;
begin
  perform public.chat_require_user();
  if char_length(v_name) < 2 then raise exception 'Channel name needs at least 2 letters or numbers'; end if;
  if exists (select 1 from public.chat_channels where kind = 'channel' and archived_at is null and lower(name) = v_name) then
    raise exception 'A channel called #% already exists', v_name;
  end if;
  insert into public.chat_channels (kind, name, description, is_private, created_by)
  values ('channel', v_name, nullif(btrim(p_description), ''), coalesce(p_is_private, false), auth.uid())
  returning id into v_id;
  insert into public.chat_members (channel_id, profile_id, is_admin) values (v_id, auth.uid(), true);
  insert into public.chat_members (channel_id, profile_id)
  select v_id, p.id from public.profiles p
   where p.id = any(coalesce(p_members, '{}')) and p.is_active and p.id <> auth.uid()
  on conflict do nothing;
  return v_id;
end $$;

create or replace function public.chat_open_dm(p_other uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_key text;
  v_id uuid;
begin
  perform public.chat_require_user();
  if p_other is null or p_other = auth.uid() then raise exception 'Choose someone else to message'; end if;
  if not exists (select 1 from public.profiles where id = p_other and is_active) then
    raise exception 'That person is not an active member';
  end if;
  v_key := least(auth.uid()::text, p_other::text) || ':' || greatest(auth.uid()::text, p_other::text);
  select id into v_id from public.chat_channels where dm_key = v_key;
  if v_id is null then
    insert into public.chat_channels (kind, dm_key, is_private, created_by)
    values ('dm', v_key, true, auth.uid())
    on conflict (dm_key) do nothing
    returning id into v_id;
    if v_id is null then select id into v_id from public.chat_channels where dm_key = v_key; end if;
    insert into public.chat_members (channel_id, profile_id) values (v_id, auth.uid()), (v_id, p_other)
    on conflict do nothing;
  end if;
  return v_id;
end $$;

create or replace function public.chat_join(p_channel uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.chat_require_user();
  if not exists (select 1 from public.chat_channels
                 where id = p_channel and kind = 'channel' and not is_private and archived_at is null) then
    raise exception 'This channel is private — ask a member to add you';
  end if;
  insert into public.chat_members (channel_id, profile_id) values (p_channel, auth.uid()) on conflict do nothing;
end $$;

create or replace function public.chat_leave(p_channel uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.chat_require_user();
  if exists (select 1 from public.chat_channels where id = p_channel and (is_default or kind = 'dm')) then
    raise exception 'You can''t leave this conversation';
  end if;
  delete from public.chat_members where channel_id = p_channel and profile_id = auth.uid();
end $$;

create or replace function public.chat_add_members(p_channel uuid, p_members uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  perform public.chat_require_user();
  if not exists (select 1 from public.chat_channels where id = p_channel and kind = 'channel' and archived_at is null) then
    raise exception 'People can only be added to channels';
  end if;
  if not public.is_chat_member(p_channel) and not public.has_permission('users.manage') then
    raise exception 'Only members can add people to this channel' using errcode = '42501';
  end if;
  insert into public.chat_members (channel_id, profile_id)
  select p_channel, p.id from public.profiles p where p.id = any(coalesce(p_members, '{}')) and p.is_active
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function public.chat_remove_member(p_channel uuid, p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.chat_require_user();
  if exists (select 1 from public.chat_channels where id = p_channel and (is_default or kind = 'dm')) then
    raise exception 'People can''t be removed from this conversation';
  end if;
  if not public.can_manage_chat_channel(p_channel) then
    raise exception 'Only channel admins can remove people' using errcode = '42501';
  end if;
  delete from public.chat_members where channel_id = p_channel and profile_id = p_member;
end $$;

create or replace function public.chat_update_channel(p_channel uuid, p_name text, p_description text)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text := public.chat_slug(p_name);
begin
  perform public.chat_require_user();
  if not public.can_manage_chat_channel(p_channel) then
    raise exception 'Only channel admins can edit this channel' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 then raise exception 'Channel name needs at least 2 letters or numbers'; end if;
  if exists (select 1 from public.chat_channels where kind = 'channel' and archived_at is null
             and lower(name) = v_name and id <> p_channel) then
    raise exception 'A channel called #% already exists', v_name;
  end if;
  update public.chat_channels set name = v_name, description = nullif(btrim(p_description), '')
   where id = p_channel and kind = 'channel';
end $$;

create or replace function public.chat_archive_channel(p_channel uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.chat_require_user();
  if not public.can_manage_chat_channel(p_channel) then
    raise exception 'Only channel admins can archive this channel' using errcode = '42501';
  end if;
  if exists (select 1 from public.chat_channels where id = p_channel and is_default) then
    raise exception 'The main team channel can''t be archived';
  end if;
  update public.chat_channels set archived_at = now() where id = p_channel and kind = 'channel';
end $$;

create or replace function public.chat_set_muted(p_channel uuid, p_muted boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.chat_require_user();
  update public.chat_members set muted = coalesce(p_muted, false)
   where channel_id = p_channel and profile_id = auth.uid();
end $$;

-- Called when a conversation is open (and every ~20s while it stays open).
create or replace function public.chat_mark_read(p_channel uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.chat_require_user();
  update public.chat_members set last_read_at = now(), viewing_at = now()
   where channel_id = p_channel and profile_id = auth.uid();
  update public.notifications set read_at = now()
   where recipient_id = auth.uid() and link = '/chat/' || p_channel and read_at is null;
end $$;

-- Called when the person leaves the conversation, so alerts resume right away.
create or replace function public.chat_stop_viewing(p_channel uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.chat_members set viewing_at = null
   where channel_id = p_channel and profile_id = auth.uid();
end $$;

-- ---------------------------------------------------------------------
-- Messages
-- ---------------------------------------------------------------------
create or replace function public.chat_send(
  p_channel uuid, p_body text, p_attachments jsonb default '[]'::jsonb, p_mentions uuid[] default '{}')
returns public.chat_messages language plpgsql security definer set search_path = public as $$
declare
  v_ch public.chat_channels;
  v_body text := btrim(coalesce(p_body, ''), E' \t\r\n');
  v_atts jsonb := '[]'::jsonb;
  v_att jsonb;
  v_mentions uuid[];
  v_msg public.chat_messages;
  v_me text;
  v_preview text;
  v_uid uuid;
begin
  perform public.chat_require_user();
  select * into v_ch from public.chat_channels where id = p_channel;
  if not found or not public.is_chat_member(p_channel) then
    raise exception 'You are not a member of this conversation' using errcode = '42501';
  end if;
  if v_ch.archived_at is not null then raise exception 'This channel is archived'; end if;
  if char_length(v_body) > 8000 then raise exception 'Message is too long (8,000 characters max)'; end if;

  if jsonb_typeof(coalesce(p_attachments, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_attachments, '[]'::jsonb)) > 10 then
    raise exception 'Attach up to 10 files per message';
  end if;
  for v_att in select * from jsonb_array_elements(coalesce(p_attachments, '[]'::jsonb)) loop
    if coalesce(v_att->>'storage_path', '') not like p_channel::text || '/%' then
      raise exception 'Invalid attachment';
    end if;
    v_atts := v_atts || jsonb_build_array(jsonb_build_object(
      'storage_path', v_att->>'storage_path',
      'file_name', left(coalesce(nullif(v_att->>'file_name', ''), 'file'), 200),
      'mime_type', left(v_att->>'mime_type', 120),
      'size_bytes', case when (v_att->>'size_bytes') ~ '^\d+$' then (v_att->>'size_bytes')::bigint end));
  end loop;
  if v_body = '' and jsonb_array_length(v_atts) = 0 then raise exception 'Type a message or attach a file'; end if;

  select coalesce(array_agg(distinct m.profile_id), '{}') into v_mentions
    from public.chat_members m
   where m.channel_id = p_channel and m.profile_id = any(coalesce(p_mentions, '{}')) and m.profile_id <> auth.uid();

  insert into public.chat_messages (channel_id, author_id, body, attachments, mentions)
  values (p_channel, auth.uid(), v_body, v_atts, v_mentions)
  returning * into v_msg;

  update public.chat_channels set last_message_at = v_msg.created_at where id = p_channel;
  update public.chat_members set last_read_at = v_msg.created_at, viewing_at = now()
   where channel_id = p_channel and profile_id = auth.uid();

  select full_name into v_me from public.profiles where id = auth.uid();
  v_preview := case when v_body <> '' then left(regexp_replace(v_body, '\s+', ' ', 'g'), 140)
                    else '📎 ' || (v_atts->0->>'file_name') end;

  if v_ch.kind = 'dm' then
    for v_uid in select profile_id from public.chat_members where channel_id = p_channel and profile_id <> auth.uid() loop
      perform public.chat_notify(v_uid, p_channel, 'chat.dm', v_me || ' sent you a message', v_preview, auth.uid());
    end loop;
  else
    foreach v_uid in array v_mentions loop
      perform public.chat_notify(v_uid, p_channel, 'chat.mention',
        v_me || ' mentioned you in #' || v_ch.name, v_preview, auth.uid());
    end loop;
  end if;
  return v_msg;
end $$;

create or replace function public.chat_edit_message(p_message uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare v_body text := btrim(coalesce(p_body, ''), E' \t\r\n');
begin
  perform public.chat_require_user();
  if char_length(v_body) > 8000 then raise exception 'Message is too long (8,000 characters max)'; end if;
  update public.chat_messages set body = v_body, edited_at = now()
   where id = p_message and author_id = auth.uid() and deleted_at is null
     and (v_body <> '' or jsonb_array_length(attachments) > 0);
  if not found then raise exception 'You can only edit your own messages' using errcode = '42501'; end if;
end $$;

create or replace function public.chat_delete_message(p_message uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.chat_require_user();
  update public.chat_messages set deleted_at = now(), body = '', attachments = '[]'::jsonb, mentions = '{}'
   where id = p_message and deleted_at is null
     and (author_id = auth.uid() or public.has_permission('users.manage'));
  if not found then raise exception 'You can only delete your own messages' using errcode = '42501'; end if;
end $$;

-- ---------------------------------------------------------------------
-- Conversation list with unread counts
-- ---------------------------------------------------------------------
create or replace function public.chat_overview()
returns table (
  channel_id uuid, kind text, name text, description text, is_private boolean, is_default boolean,
  is_member boolean, is_admin boolean, muted boolean, member_count integer, last_message_at timestamptz,
  unread integer, dm_other_id uuid, last_body text, last_author_id uuid)
language sql stable security definer set search_path = public as $$
  select c.id, c.kind, c.name, c.description, c.is_private, c.is_default,
         m.profile_id is not null, coalesce(m.is_admin, false), coalesce(m.muted, false),
         (select count(*)::int from public.chat_members x where x.channel_id = c.id),
         c.last_message_at,
         case when m.profile_id is null then 0 else
           (select count(*)::int from public.chat_messages cm
             where cm.channel_id = c.id and cm.created_at > m.last_read_at
               and cm.author_id is distinct from auth.uid() and cm.deleted_at is null) end,
         case when c.kind = 'dm' then
           (select x.profile_id from public.chat_members x where x.channel_id = c.id and x.profile_id <> auth.uid() limit 1) end,
         lm.body_preview, lm.author_id
    from public.chat_channels c
    left join public.chat_members m on m.channel_id = c.id and m.profile_id = auth.uid()
    left join lateral (
      select case when cm.deleted_at is not null then 'Message deleted'
                  when cm.body <> '' then left(cm.body, 120)
                  else '📎 ' || (cm.attachments->0->>'file_name') end as body_preview,
             cm.author_id
        from public.chat_messages cm where cm.channel_id = c.id
       order by cm.created_at desc limit 1
    ) lm on m.profile_id is not null
   where public.is_active_user()
     and c.archived_at is null
     and (m.profile_id is not null or (c.kind = 'channel' and not c.is_private))
   order by c.is_default desc, coalesce(c.last_message_at, c.created_at) desc;
$$;

-- Number of conversations with unread messages (sidebar badge)
create or replace function public.chat_unread_count()
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from public.chat_members m
    join public.chat_channels c on c.id = m.channel_id and c.archived_at is null
   where m.profile_id = auth.uid() and not m.muted
     and exists (select 1 from public.chat_messages cm
                 where cm.channel_id = m.channel_id and cm.created_at > m.last_read_at
                   and cm.author_id is distinct from auth.uid() and cm.deleted_at is null);
$$;

-- ---------------------------------------------------------------------
-- Everyone is in the main team channel
-- ---------------------------------------------------------------------
create or replace function public.chat_join_default_channels()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.chat_members (channel_id, profile_id)
  select c.id, new.id from public.chat_channels c where c.is_default and c.archived_at is null
  on conflict do nothing;
  return new;
end $$;

create trigger trg_profiles_join_chat after insert on public.profiles
  for each row execute function public.chat_join_default_channels();

insert into public.chat_channels (kind, name, description, is_default, created_by)
values ('channel', 'general', 'Everyone at NthLift — announcements and team chat', true,
        (select id from public.profiles where role_id = 'super_admin' order by created_at limit 1));
insert into public.chat_members (channel_id, profile_id, is_admin)
select c.id, p.id, p.role_id in ('super_admin', 'admin')
  from public.chat_channels c cross join public.profiles p
 where c.is_default
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Row-level security: read-only from the API; writes use the functions above
-- ---------------------------------------------------------------------
alter table public.chat_channels enable row level security;
alter table public.chat_members enable row level security;
alter table public.chat_messages enable row level security;

create policy chat_channels_read on public.chat_channels for select to authenticated
  using (public.is_active_user() and (public.is_chat_member(id)
         or (kind = 'channel' and not is_private and archived_at is null)));
create policy chat_members_read on public.chat_members for select to authenticated
  using (public.is_active_user() and public.is_chat_member(channel_id));
create policy chat_messages_read on public.chat_messages for select to authenticated
  using (public.is_active_user() and public.is_chat_member(channel_id));

revoke all on public.chat_channels, public.chat_members, public.chat_messages from anon;
revoke insert, update, delete on public.chat_channels, public.chat_members, public.chat_messages from authenticated;
grant select on public.chat_channels, public.chat_members, public.chat_messages to authenticated;

revoke execute on function
  public.is_chat_member(uuid, uuid), public.can_manage_chat_channel(uuid), public.chat_require_user(),
  public.chat_slug(text), public.chat_notify(uuid, uuid, text, text, text, uuid),
  public.chat_create_channel(text, text, boolean, uuid[]), public.chat_open_dm(uuid), public.chat_join(uuid),
  public.chat_leave(uuid), public.chat_add_members(uuid, uuid[]), public.chat_remove_member(uuid, uuid),
  public.chat_update_channel(uuid, text, text), public.chat_archive_channel(uuid),
  public.chat_set_muted(uuid, boolean), public.chat_mark_read(uuid), public.chat_stop_viewing(uuid),
  public.chat_send(uuid, text, jsonb, uuid[]), public.chat_edit_message(uuid, text),
  public.chat_delete_message(uuid), public.chat_overview(), public.chat_unread_count(),
  public.chat_join_default_channels()
from public, anon;
grant execute on function
  public.is_chat_member(uuid, uuid), public.chat_create_channel(text, text, boolean, uuid[]),
  public.chat_open_dm(uuid), public.chat_join(uuid), public.chat_leave(uuid),
  public.chat_add_members(uuid, uuid[]), public.chat_remove_member(uuid, uuid),
  public.chat_update_channel(uuid, text, text), public.chat_archive_channel(uuid),
  public.chat_set_muted(uuid, boolean), public.chat_mark_read(uuid), public.chat_stop_viewing(uuid),
  public.chat_send(uuid, text, jsonb, uuid[]), public.chat_edit_message(uuid, text),
  public.chat_delete_message(uuid), public.chat_overview(), public.chat_unread_count()
to authenticated;
-- Internal helpers: never callable through the API (Supabase grants new functions to signed-in users by default)
revoke execute on function public.chat_notify(uuid, uuid, text, text, text, uuid),
  public.chat_require_user(), public.can_manage_chat_channel(uuid), public.chat_join_default_channels(),
  public.chat_slug(text) from authenticated;
alter function public.chat_slug(text) set search_path = public;

-- ---------------------------------------------------------------------
-- Files shared in chat: private bucket, path <channel_id>/<uuid>-<filename>
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-files', 'chat-files', false, 52428800)
on conflict (id) do nothing;

create policy "chat files: members read" on storage.objects for select to authenticated
  using (bucket_id = 'chat-files' and public.is_chat_member(public.storage_task_id(name)));
create policy "chat files: members upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files' and public.is_active_user()
              and public.is_chat_member(public.storage_task_id(name)));

-- ---------------------------------------------------------------------
-- Live updates
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.chat_messages, public.chat_members;
  end if;
end $$;
