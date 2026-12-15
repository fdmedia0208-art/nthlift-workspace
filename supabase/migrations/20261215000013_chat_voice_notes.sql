-- Voice notes in Team Chat: keep each note's length and waveform on the message attachment,
-- and show "🎤 Voice note" in notifications and the conversation list.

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
      'size_bytes', case when (v_att->>'size_bytes') ~ '^\d+$' then (v_att->>'size_bytes')::bigint end)
      -- voice notes: length (ms) and up to 64 waveform bars (0-100)
      || case when (v_att->>'duration_ms') ~ '^\d{1,7}$' and (v_att->>'duration_ms')::int <= 3600000
              then jsonb_build_object('duration_ms', (v_att->>'duration_ms')::int) else '{}'::jsonb end
      || case when jsonb_typeof(v_att->'waveform') = 'array' and jsonb_array_length(v_att->'waveform') between 1 and 64
              then jsonb_build_object('waveform', (select jsonb_agg(least(100, greatest(0, round(x::numeric)))::int)
                                                     from jsonb_array_elements_text(v_att->'waveform') x
                                                    where x ~ '^\d+(\.\d+)?$'))
              else '{}'::jsonb end);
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
                    when v_atts->0 ? 'duration_ms' then '🎤 Voice note'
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
                  when cm.attachments->0 ? 'duration_ms' then '🎤 Voice note'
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
