-- =====================================================================
-- NthLift Workspace — business logic
-- Permission helpers, activity logging, notifications, workflow RPCs,
-- automations (overdue / reminders), stats & reports.
-- All workflow writes go through SECURITY DEFINER functions that check
-- permissions server-side; RLS (migration 0003) blocks everything else.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Permission helpers
-- ---------------------------------------------------------------------
create or replace function public.user_has_permission(p_user uuid, p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_user and p.is_active
      and (p.role_id = 'super_admin'
           or exists (select 1 from public.role_permissions rp
                      where rp.role_id = p.role_id and rp.permission_key = p_key))
  );
$$;

create or replace function public.has_permission(p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.user_has_permission(auth.uid(), p_key);
$$;

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and is_active);
$$;

create or replace function public.is_task_assignee(p_task uuid, p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.task_assignees where task_id = p_task and profile_id = p_user);
$$;

-- true when the current user leads a team that one of the task's assignees belongs to
create or replace function public.leads_task_assignee(p_task uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.task_assignees ta
    join public.team_members tm on tm.profile_id = ta.profile_id
    join public.teams t on t.id = tm.team_id
    where ta.task_id = p_task and t.lead_id = auth.uid()
  );
$$;

create or replace function public.leads_profile(p_profile uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.team_members tm join public.teams t on t.id = tm.team_id
    where tm.profile_id = p_profile and t.lead_id = auth.uid()
  );
$$;

create or replace function public.can_view_task(p_task uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_active_user() and (
    public.has_permission('tasks.view_all')
    or public.is_task_assignee(p_task)
    or exists (select 1 from public.tasks t where t.id = p_task and t.created_by = auth.uid())
    or (public.has_permission('tasks.view_team') and public.leads_task_assignee(p_task))
  );
$$;

-- edit / deadline / priority / status-override rights
create or replace function public.can_manage_task(p_task uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_active_user() and (
    public.has_permission('tasks.edit_any')
    or (public.has_permission('tasks.assign') and (
          exists (select 1 from public.tasks t where t.id = p_task and t.created_by = auth.uid())
          or (public.has_permission('tasks.view_team') and public.leads_task_assignee(p_task))))
  );
$$;

-- reviewers may never review their own work
create or replace function public.can_review_task(p_task uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_permission('reviews.approve')
     and public.can_view_task(p_task)
     and not public.is_task_assignee(p_task);
$$;

-- ---------------------------------------------------------------------
-- Activity log + notifications primitives
-- ---------------------------------------------------------------------
create or replace function public.log_activity(
  p_task uuid, p_action text, p_details jsonb default '{}'::jsonb,
  p_from public.task_status default null, p_to public.task_status default null,
  p_client uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.activity_logs (task_id, client_id, actor_id, action, from_status, to_status, details)
  values (p_task,
          coalesce(p_client, (select client_id from public.tasks where id = p_task)),
          auth.uid(), p_action, p_from, p_to, coalesce(p_details, '{}'::jsonb));
end $$;

-- Respects per-user preferences: notification_prefs.types.<type> = false disables that type in-app.
create or replace function public.notify(
  p_recipient uuid, p_type text, p_title text, p_body text default null,
  p_task uuid default null, p_actor uuid default auth.uid())
returns void language plpgsql security definer set search_path = public as $$
declare
  v_prefs jsonb;
  v_active boolean;
begin
  if p_recipient is null or p_recipient is not distinct from p_actor then
    return;   -- never notify people about their own actions
  end if;
  select notification_prefs, is_active into v_prefs, v_active from public.profiles where id = p_recipient;
  if not found or not v_active then return; end if;
  if coalesce((v_prefs->'types'->>p_type)::boolean, true) = false then return; end if;
  insert into public.notifications (recipient_id, actor_id, task_id, type, title, body, link)
  values (p_recipient, p_actor, p_task, p_type, p_title, p_body,
          case when p_task is not null then '/tasks/' || p_task end);
end $$;

create or replace function public.notify_task_assignees(
  p_task uuid, p_type text, p_title text, p_body text default null, p_actor uuid default auth.uid())
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select profile_id from public.task_assignees where task_id = p_task loop
    perform public.notify(r.profile_id, p_type, p_title, p_body, p_task, p_actor);
  end loop;
end $$;

-- managers of a task: whoever assigned / created it; falls back to all reviewers
create or replace function public.notify_task_managers(
  p_task uuid, p_type text, p_title text, p_body text default null, p_actor uuid default auth.uid())
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_count int := 0;
begin
  for r in
    select distinct x.uid from (
      select assigned_by as uid from public.tasks where id = p_task
      union select created_by from public.tasks where id = p_task
      union select t.lead_id from public.task_assignees ta
              join public.team_members tm on tm.profile_id = ta.profile_id
              join public.teams t on t.id = tm.team_id
             where ta.task_id = p_task and ta.is_primary
    ) x
    where x.uid is not null and not public.is_task_assignee(p_task, x.uid)
  loop
    perform public.notify(r.uid, p_type, p_title, p_body, p_task, p_actor);
    v_count := v_count + 1;
  end loop;
  if v_count = 0 then
    for r in select p.id from public.profiles p
             where p.is_active and public.user_has_permission(p.id, 'reviews.approve')
               and public.user_has_permission(p.id, 'tasks.view_all')
               and not public.is_task_assignee(p_task, p.id)
    loop
      perform public.notify(r.id, p_type, p_title, p_body, p_task, p_actor);
    end loop;
  end if;
end $$;

create or replace function public.task_label(p_task uuid)
returns text language sql stable security definer set search_path = public as $$
  select '#' || task_number || ' ' || title from public.tasks where id = p_task;
$$;

-- ---------------------------------------------------------------------
-- New auth user -> profile. First user ever becomes super admin.
-- Role can only come from app_metadata (settable by service role only).
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role text;
begin
  if not exists (select 1 from public.profiles) then
    v_role := 'super_admin';
  else
    v_role := coalesce(new.raw_app_meta_data->>'role', 'employee');
    if not exists (select 1 from public.roles where id = v_role) then
      v_role := 'employee';
    end if;
  end if;
  insert into public.profiles (id, email, full_name, role_id, job_title, is_demo)
  values (new.id, new.email,
          coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), split_part(new.email, '@', 1)),
          v_role,
          new.raw_user_meta_data->>'job_title',
          coalesce((new.raw_app_meta_data->>'is_demo')::boolean, false))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Only user managers may change role / active state / email; protect last super admin.
create or replace function public.protect_profile_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;   -- service role / maintenance
  if not public.user_has_permission(auth.uid(), 'users.manage') then
    new.role_id := old.role_id;
    new.is_active := old.is_active;
    new.email := old.email;
    new.weekly_capacity_hours := old.weekly_capacity_hours;
    new.is_demo := old.is_demo;
  else
    if new.role_id = 'super_admin' and old.role_id <> 'super_admin'
       and (select role_id from public.profiles where id = auth.uid()) <> 'super_admin' then
      raise exception 'Only a super admin can grant the super admin role';
    end if;
    if old.role_id = 'super_admin' and (new.role_id <> 'super_admin' or not new.is_active)
       and (select count(*) from public.profiles where role_id = 'super_admin' and is_active) <= 1 then
      raise exception 'At least one active super admin is required';
    end if;
  end if;
  return new;
end $$;

create trigger trg_profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_fields();

-- ---------------------------------------------------------------------
-- Task triggers
-- ---------------------------------------------------------------------
create or replace function public.tasks_before_write()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    -- Status changes must go through the workflow functions (validated transitions)
    if new.status is distinct from old.status
       and auth.uid() is not null
       and coalesce(current_setting('nthlift.via_rpc', true), '') <> 'on' then
      raise exception 'Status changes must use change_task_status()';
    end if;
    if new.deadline is distinct from old.deadline then
      new.overdue_notified_at := null;
      new.reminder_sent_at := null;
    end if;
  end if;

  if tg_op = 'INSERT' or new.status is distinct from old.status then
    case new.status
      when 'assigned' then new.assigned_at := coalesce(new.assigned_at, now());
      when 'acknowledged' then new.acknowledged_at := coalesce(new.acknowledged_at, now());
      when 'in_progress' then
        new.acknowledged_at := coalesce(new.acknowledged_at, now());
        new.started_at := coalesce(new.started_at, now());
      when 'internal_review', 'resubmitted' then new.submitted_at := now();
      when 'approved' then new.approved_at := now();
      when 'completed' then
        new.approved_at := coalesce(new.approved_at, now());
        new.completed_at := now();
      else null;
    end case;
    -- re-opening clears completion stamps
    if new.status not in ('approved', 'completed') then
      new.approved_at := null;
      new.completed_at := null;
    end if;
  end if;
  return new;
end $$;

create trigger trg_tasks_before_write before insert or update on public.tasks
  for each row execute function public.tasks_before_write();

create or replace function public.tasks_after_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_changed text[] := '{}';
  v_label text := '#' || new.task_number || ' ' || new.title;
begin
  if tg_op = 'INSERT' then
    perform public.log_activity(new.id, 'task.created',
      jsonb_build_object('title', new.title, 'priority', new.priority, 'deadline', new.deadline),
      null, new.status, new.client_id);
    return new;
  end if;

  if new.status is distinct from old.status then
    perform public.log_activity(new.id, 'status.changed', '{}'::jsonb, old.status, new.status);
    if old.status = 'draft' and new.status <> 'draft' then
      perform public.log_activity(new.id, 'task.assigned', '{}'::jsonb);
      perform public.notify_task_assignees(new.id, 'task.assigned', 'New task assigned', v_label);
    end if;
    if new.status = 'completed' then
      perform public.notify_task_managers(new.id, 'task.completed', 'Task completed', v_label);
    end if;
  end if;

  if new.status <> 'draft' then
    if new.deadline is distinct from old.deadline then
      perform public.notify_task_assignees(new.id, 'deadline.changed', 'Deadline changed',
        v_label || ' — new deadline ' || to_char(new.deadline at time zone
          (select timezone from public.company_settings where id = 1), 'DD Mon YYYY HH24:MI'));
    end if;
    if new.priority = 'urgent' and old.priority is distinct from 'urgent' then
      perform public.notify_task_assignees(new.id, 'task.urgent', 'Task marked URGENT', v_label);
    end if;
  end if;

  if new.title is distinct from old.title then v_changed := array_append(v_changed, 'title'); end if;
  if new.deadline is distinct from old.deadline then v_changed := array_append(v_changed, 'deadline'); end if;
  if new.priority is distinct from old.priority then v_changed := array_append(v_changed, 'priority'); end if;
  if new.client_id is distinct from old.client_id then v_changed := array_append(v_changed, 'client'); end if;
  if new.category_id is distinct from old.category_id then v_changed := array_append(v_changed, 'category'); end if;
  if new.instructions is distinct from old.instructions
     or new.description is distinct from old.description
     or new.notes is distinct from old.notes then v_changed := array_append(v_changed, 'details'); end if;
  if new.custom_fields is distinct from old.custom_fields then v_changed := array_append(v_changed, 'fields'); end if;
  if array_length(v_changed, 1) > 0 then
    perform public.log_activity(new.id, 'task.updated',
      jsonb_build_object('fields', to_jsonb(v_changed),
                         'old_deadline', old.deadline, 'new_deadline', new.deadline,
                         'old_priority', old.priority, 'new_priority', new.priority));
  end if;
  return new;
end $$;

create trigger trg_tasks_after_write after insert or update on public.tasks
  for each row execute function public.tasks_after_write();

-- assignees
create or replace function public.task_assignees_after_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_task public.tasks;
  v_ctx text := coalesce(current_setting('nthlift.assign_context', true), '');
begin
  if tg_op = 'INSERT' then
    select * into v_task from public.tasks where id = new.task_id;
    perform public.log_activity(new.task_id, 'assignee.added',
      jsonb_build_object('profile_id', new.profile_id, 'is_primary', new.is_primary,
                         'name', (select full_name from public.profiles where id = new.profile_id)));
    if v_task.status <> 'draft' then
      if v_ctx = 'reassign' then
        perform public.notify(new.profile_id, 'task.reassigned', 'Task reassigned to you',
          '#' || v_task.task_number || ' ' || v_task.title, new.task_id);
      else
        perform public.notify(new.profile_id, 'task.assigned', 'New task assigned',
          '#' || v_task.task_number || ' ' || v_task.title, new.task_id);
      end if;
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    select * into v_task from public.tasks where id = old.task_id;
    if not found then return old; end if;          -- task itself is being deleted
    perform public.log_activity(old.task_id, 'assignee.removed',
      jsonb_build_object('profile_id', old.profile_id,
                         'name', (select full_name from public.profiles where id = old.profile_id)));
    if v_task.status <> 'draft' then
      perform public.notify(old.profile_id, 'task.reassigned', 'Task reassigned',
        'You are no longer assigned to #' || v_task.task_number || ' ' || v_task.title, old.task_id);
    end if;
    return old;
  end if;
  return null;
end $$;

create trigger trg_task_assignees_after_write after insert or delete on public.task_assignees
  for each row execute function public.task_assignees_after_write();

-- comments: mentions, feedback, clarification requests
create or replace function public.task_comments_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_label text := public.task_label(new.task_id);
  v_uid uuid;
  v_snippet text := left(new.body, 140);
begin
  perform public.log_activity(new.task_id,
    case new.kind when 'feedback' then 'feedback.added'
                  when 'clarification' then 'clarification.requested'
                  when 'revision_request' then 'revision.feedback'
                  else 'comment.added' end,
    jsonb_build_object('comment_id', new.id, 'internal', new.is_internal, 'snippet', v_snippet));

  if coalesce(current_setting('nthlift.suppress_comment_notify', true), '') = 'on' then
    return new;
  end if;

  foreach v_uid in array new.mentions loop
    -- internal notes only reach people allowed to read them
    if not new.is_internal or public.user_has_permission(v_uid, 'reviews.approve') then
      perform public.notify(v_uid, 'comment.mention', 'You were mentioned on ' || v_label, v_snippet, new.task_id);
    end if;
  end loop;

  if new.kind = 'feedback' and not new.is_internal then
    perform public.notify_task_assignees(new.task_id, 'feedback.added', 'New feedback on ' || v_label, v_snippet);
  elsif new.kind = 'clarification' then
    perform public.notify_task_managers(new.task_id, 'clarification.requested', 'Clarification requested', v_label || ': ' || v_snippet);
  elsif new.kind = 'comment' and not new.is_internal then
    -- replies reach the parent author
    if new.parent_id is not null then
      perform public.notify((select author_id from public.task_comments where id = new.parent_id),
        'comment.reply', 'New reply on ' || v_label, v_snippet, new.task_id);
    end if;
  end if;
  return new;
end $$;

create trigger trg_task_comments_after_insert after insert on public.task_comments
  for each row execute function public.task_comments_after_insert();

-- attachments: logging + approved-version lock
create or replace function public.task_attachments_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.log_activity(new.task_id,
      case new.kind when 'link' then 'link.added' else 'file.uploaded' end,
      jsonb_build_object('file_name', new.file_name, 'section', new.section, 'attachment_id', new.id));
    return new;
  end if;
  if exists (select 1 from public.task_submissions s
             where s.id = old.submission_id and s.is_locked) then
    raise exception 'This file belongs to an approved, locked version and cannot be changed';
  end if;
  if tg_op = 'DELETE' then
    if exists (select 1 from public.tasks where id = old.task_id) then
      perform public.log_activity(old.task_id, 'file.removed', jsonb_build_object('file_name', old.file_name));
    end if;
    return old;
  end if;
  return new;
end $$;

create trigger trg_task_attachments_insert after insert on public.task_attachments
  for each row execute function public.task_attachments_guard();
create trigger trg_task_attachments_change before update or delete on public.task_attachments
  for each row execute function public.task_attachments_guard();

create or replace function public.task_submissions_guard()
returns trigger language plpgsql as $$
begin
  if old.is_locked then
    if tg_op = 'DELETE' and not exists (select 1 from public.tasks where id = old.task_id) then
      return old;   -- whole task deleted by an authorised user
    end if;
    raise exception 'Approved versions are locked and cannot be modified';
  end if;
  return coalesce(new, old);
end $$;

create trigger trg_task_submissions_guard before update or delete on public.task_submissions
  for each row execute function public.task_submissions_guard();

create or replace function public.clients_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.activity_logs (client_id, actor_id, action, details)
  values (new.id, auth.uid(), 'client.created', jsonb_build_object('name', new.name));
  return new;
end $$;

create trigger trg_clients_after_insert after insert on public.clients
  for each row execute function public.clients_after_insert();

-- ---------------------------------------------------------------------
-- RPC: create_task  (Quick Assign, Bulk Assign, templates, duplicates)
-- payload: { title, category_id, client_id?, project_id?, priority?, deadline?,
--            instructions?, description?, notes?, custom_fields?, estimated_hours?,
--            primary_assignee_id?, assignee_ids?[], status? ('draft'|'assigned'),
--            template_id?, duplicated_from?, reference_links?[{url,name}] }
-- ---------------------------------------------------------------------
create or replace function public.create_task(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_status public.task_status := coalesce(nullif(p->>'status', ''), 'assigned')::public.task_status;
  v_primary uuid := nullif(p->>'primary_assignee_id', '')::uuid;
  v_assignees uuid[];
  v_id uuid;
  v_a uuid;
  v_link jsonb;
begin
  if not public.has_permission('tasks.create') then
    raise exception 'You do not have permission to create tasks' using errcode = '42501';
  end if;
  if v_status not in ('draft', 'assigned') then
    raise exception 'New tasks must be draft or assigned';
  end if;
  if coalesce(trim(p->>'title'), '') = '' then raise exception 'Task title is required'; end if;
  if nullif(p->>'category_id', '') is null then raise exception 'Task category is required'; end if;

  select coalesce(array_agg(distinct x::uuid), '{}') into v_assignees
  from jsonb_array_elements_text(coalesce(p->'assignee_ids', '[]'::jsonb)) x where x <> '';
  if v_primary is not null and not (v_primary = any(v_assignees)) then
    v_assignees := v_primary || v_assignees;
  end if;
  if v_primary is null and array_length(v_assignees, 1) > 0 then
    v_primary := v_assignees[1];
  end if;

  if v_status = 'assigned' then
    if not public.has_permission('tasks.assign') then
      raise exception 'You do not have permission to assign tasks' using errcode = '42501';
    end if;
    if coalesce(array_length(v_assignees, 1), 0) = 0 then raise exception 'Assign at least one employee'; end if;
    if nullif(p->>'deadline', '') is null then raise exception 'Deadline is required'; end if;
  end if;

  if exists (select 1 from unnest(v_assignees) a
             where not exists (select 1 from public.profiles pr where pr.id = a and pr.is_active)) then
    raise exception 'One or more selected employees are inactive or do not exist';
  end if;

  insert into public.tasks (title, client_id, project_id, category_id, status, priority, deadline,
                            instructions, description, notes, custom_fields, estimated_hours,
                            created_by, assigned_by, template_id, duplicated_from)
  values (trim(p->>'title'),
          nullif(p->>'client_id', '')::uuid,
          nullif(p->>'project_id', '')::uuid,
          (p->>'category_id')::uuid,
          v_status,
          coalesce(nullif(p->>'priority', ''), 'normal')::public.task_priority,
          nullif(p->>'deadline', '')::timestamptz,
          nullif(p->>'instructions', ''),
          nullif(p->>'description', ''),
          nullif(p->>'notes', ''),
          coalesce(p->'custom_fields', '{}'::jsonb),
          nullif(p->>'estimated_hours', '')::numeric,
          v_uid,
          case when v_status = 'assigned' then v_uid end,
          nullif(p->>'template_id', '')::uuid,
          nullif(p->>'duplicated_from', '')::uuid)
  returning id into v_id;

  foreach v_a in array v_assignees loop
    insert into public.task_assignees (task_id, profile_id, is_primary, assigned_by)
    values (v_id, v_a, v_a = v_primary, v_uid);
  end loop;

  for v_link in select * from jsonb_array_elements(coalesce(p->'reference_links', '[]'::jsonb)) loop
    if coalesce(v_link->>'url', '') <> '' then
      insert into public.task_attachments (task_id, uploaded_by, section, kind, file_name, external_url)
      values (v_id, v_uid, 'reference', 'link',
              coalesce(nullif(v_link->>'name', ''), v_link->>'url'), v_link->>'url');
    end if;
  end loop;

  return v_id;
end $$;

-- assign a draft (keeps its assignees, or sets them)
create or replace function public.assign_draft(p_task uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_task public.tasks;
begin
  select * into v_task from public.tasks where id = p_task for update;
  if not found then raise exception 'Task not found'; end if;
  if v_task.status <> 'draft' then raise exception 'Only drafts can be assigned'; end if;
  if not (public.has_permission('tasks.assign') and public.can_manage_task(p_task)) then
    raise exception 'You do not have permission to assign this task' using errcode = '42501';
  end if;
  if not exists (select 1 from public.task_assignees where task_id = p_task) then
    raise exception 'Add at least one assignee before assigning';
  end if;
  if v_task.deadline is null then raise exception 'Set a deadline before assigning'; end if;
  perform set_config('nthlift.via_rpc', 'on', true);
  update public.tasks set status = 'assigned', assigned_by = auth.uid(), assigned_at = now() where id = p_task;
  perform set_config('nthlift.via_rpc', '', true);
end $$;

-- ---------------------------------------------------------------------
-- RPC: reassign_task
-- ---------------------------------------------------------------------
create or replace function public.reassign_task(p_task uuid, p_primary uuid, p_collaborators uuid[] default '{}')
returns void language plpgsql security definer set search_path = public as $$
declare
  v_new uuid[];
  v_a uuid;
begin
  if not exists (select 1 from public.tasks where id = p_task) then raise exception 'Task not found'; end if;
  if not (public.has_permission('tasks.reassign')
          or (public.has_permission('tasks.assign') and public.can_manage_task(p_task))) then
    raise exception 'You do not have permission to reassign this task' using errcode = '42501';
  end if;
  if p_primary is null then raise exception 'A primary owner is required'; end if;
  v_new := array(select distinct x from unnest(p_primary || coalesce(p_collaborators, '{}')) x where x is not null);
  if exists (select 1 from unnest(v_new) a
             where not exists (select 1 from public.profiles pr where pr.id = a and pr.is_active)) then
    raise exception 'One or more selected employees are inactive or do not exist';
  end if;

  perform set_config('nthlift.assign_context', 'reassign', true);
  delete from public.task_assignees where task_id = p_task and not (profile_id = any(v_new));
  update public.task_assignees set is_primary = false where task_id = p_task and is_primary;
  foreach v_a in array v_new loop
    insert into public.task_assignees (task_id, profile_id, is_primary, assigned_by)
    values (p_task, v_a, v_a = p_primary, auth.uid())
    on conflict (task_id, profile_id) do update set is_primary = excluded.is_primary;
  end loop;
  perform set_config('nthlift.assign_context', '', true);

  update public.tasks set assigned_by = auth.uid() where id = p_task;
  perform public.log_activity(p_task, 'task.reassigned',
    jsonb_build_object('primary', p_primary, 'primary_name', (select full_name from public.profiles where id = p_primary),
                       'assignees', to_jsonb(v_new)));
end $$;

-- ---------------------------------------------------------------------
-- RPC: request revision (shared by review + kanban override)
-- ---------------------------------------------------------------------
create or replace function public._request_revision(p_task uuid, p_submission uuid, p_feedback text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_round int;
begin
  if coalesce(trim(p_feedback), '') = '' then
    raise exception 'Feedback is required when requesting a revision';
  end if;
  update public.tasks set revision_count = revision_count + 1 where id = p_task
    returning revision_count into v_round;
  if p_submission is not null then
    update public.task_submissions
       set status = 'revision_requested', reviewed_by = auth.uid(), reviewed_at = now(), review_feedback = p_feedback
     where id = p_submission;
  end if;
  insert into public.task_revisions (task_id, submission_id, round_number, requested_by, feedback)
  values (p_task, p_submission, v_round, auth.uid(), p_feedback);

  perform set_config('nthlift.suppress_comment_notify', 'on', true);
  insert into public.task_comments (task_id, author_id, body, kind)
  values (p_task, auth.uid(), p_feedback, 'revision_request');
  perform set_config('nthlift.suppress_comment_notify', '', true);

  perform set_config('nthlift.via_rpc', 'on', true);
  update public.tasks set status = 'revision_required' where id = p_task;
  perform set_config('nthlift.via_rpc', '', true);

  perform public.log_activity(p_task, 'revision.requested',
    jsonb_build_object('round', v_round, 'submission_id', p_submission, 'feedback', left(p_feedback, 300)));
  perform public.notify_task_assignees(p_task, 'revision.requested',
    'Revision requested (round ' || v_round || ')', public.task_label(p_task) || ': ' || left(p_feedback, 140));
end $$;

create or replace function public._approve(p_task uuid, p_submission uuid, p_feedback text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_auto boolean;
begin
  select auto_complete_on_approval into v_auto from public.company_settings where id = 1;
  if p_submission is not null then
    update public.task_submissions
       set status = 'approved', is_locked = true, reviewed_by = auth.uid(), reviewed_at = now(),
           review_feedback = nullif(trim(coalesce(p_feedback, '')), '')
     where id = p_submission;
  end if;
  update public.task_submissions set status = 'superseded'
   where task_id = p_task and status = 'pending' and id is distinct from p_submission;

  if coalesce(trim(p_feedback), '') <> '' then
    perform set_config('nthlift.suppress_comment_notify', 'on', true);
    insert into public.task_comments (task_id, author_id, body, kind) values (p_task, auth.uid(), p_feedback, 'feedback');
    perform set_config('nthlift.suppress_comment_notify', '', true);
  end if;

  perform set_config('nthlift.via_rpc', 'on', true);
  update public.tasks set status = 'approved' where id = p_task;
  if coalesce(v_auto, true) then
    update public.tasks set status = 'completed' where id = p_task;
  end if;
  perform set_config('nthlift.via_rpc', '', true);

  perform public.log_activity(p_task, 'task.approved', jsonb_build_object('submission_id', p_submission));
  perform public.notify_task_assignees(p_task, 'task.approved', 'Work approved', public.task_label(p_task));
end $$;

-- ---------------------------------------------------------------------
-- RPC: change_task_status (dropdown + kanban)
-- ---------------------------------------------------------------------
create or replace function public.change_task_status(p_task uuid, p_status public.task_status, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_task public.tasks;
  v_assignee boolean;
  v_manager boolean;
  v_pending uuid;
begin
  select * into v_task from public.tasks where id = p_task for update;
  if not found or not public.can_view_task(p_task) then
    raise exception 'Task not found' using errcode = '42501';
  end if;
  if v_task.status = p_status then return; end if;

  v_assignee := public.is_task_assignee(p_task);
  v_manager := public.can_manage_task(p_task);

  if p_status in ('approved', 'completed') then
    if not public.can_review_task(p_task) then
      raise exception 'Only a reviewer (not the assignee) can approve or complete a task' using errcode = '42501';
    end if;
    if p_status = 'completed' and v_task.status = 'approved' then
      perform set_config('nthlift.via_rpc', 'on', true);
      update public.tasks set status = 'completed' where id = p_task;
      perform set_config('nthlift.via_rpc', '', true);
      return;
    end if;
    select id into v_pending from public.task_submissions
     where task_id = p_task and status = 'pending' order by version_number desc limit 1;
    perform public._approve(p_task, v_pending, p_note);
    if p_status = 'approved' and v_task.status <> 'approved' then
      -- caller explicitly wanted "approved" only (auto-complete may have moved it on)
      null;
    end if;
    return;
  end if;

  if p_status = 'revision_required' then
    if not public.can_review_task(p_task) then
      raise exception 'Only a reviewer can request a revision' using errcode = '42501';
    end if;
    select id into v_pending from public.task_submissions
     where task_id = p_task and status = 'pending' order by version_number desc limit 1;
    perform public._request_revision(p_task, v_pending, p_note);
    return;
  end if;

  if p_status in ('internal_review', 'resubmitted') then
    raise exception 'Submit work (file or link) to send a task for review';
  end if;

  if p_status = 'draft' then
    if not v_manager then raise exception 'Only managers can move a task back to draft' using errcode = '42501'; end if;
  elsif v_manager then
    null;  -- managers may move between assigned / acknowledged / in progress freely (incl. reopening)
  elsif v_assignee then
    if not ((v_task.status = 'assigned' and p_status in ('acknowledged', 'in_progress'))
         or (v_task.status = 'acknowledged' and p_status = 'in_progress')
         or (v_task.status = 'revision_required' and p_status = 'in_progress')) then
      raise exception 'You cannot move this task from % to %', v_task.status, p_status using errcode = '42501';
    end if;
  else
    raise exception 'You do not have permission to change this task' using errcode = '42501';
  end if;

  perform set_config('nthlift.via_rpc', 'on', true);
  update public.tasks set status = p_status where id = p_task;
  perform set_config('nthlift.via_rpc', '', true);
  if coalesce(trim(p_note), '') <> '' then
    perform public.log_activity(p_task, 'status.note', jsonb_build_object('note', p_note));
  end if;
end $$;

-- ---------------------------------------------------------------------
-- RPC: submit_work
-- items: [{kind:'file'|'link', file_name, storage_path?, external_url?, mime_type?, size_bytes?}]
-- ---------------------------------------------------------------------
create or replace function public.submit_work(p_task uuid, p_notes text, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_task public.tasks;
  v_version int;
  v_label text;
  v_sub uuid;
  v_item jsonb;
  v_count int := 0;
begin
  select * into v_task from public.tasks where id = p_task for update;
  if not found then raise exception 'Task not found'; end if;
  if not public.is_task_assignee(p_task) or not public.is_active_user() then
    raise exception 'Only assigned team members can submit work' using errcode = '42501';
  end if;
  if v_task.status in ('draft', 'approved', 'completed') then
    raise exception 'This task cannot receive submissions in status %', v_task.status;
  end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'Attach at least one file or link';
  end if;

  update public.task_submissions set status = 'superseded' where task_id = p_task and status = 'pending';

  select coalesce(max(version_number), 0) + 1 into v_version from public.task_submissions where task_id = p_task;
  v_label := case when v_task.revision_count = 0 then 'Version ' || v_version
                  else 'Revision ' || v_task.revision_count end;

  insert into public.task_submissions (task_id, submitted_by, version_number, label, notes)
  values (p_task, auth.uid(), v_version, v_label, nullif(trim(coalesce(p_notes, '')), ''))
  returning id into v_sub;

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.task_attachments (task_id, uploaded_by, section, kind, file_name, storage_path,
                                         external_url, mime_type, size_bytes, submission_id)
    values (p_task, auth.uid(),
            case when v_task.revision_count = 0 then 'final' else 'revision' end::public.attachment_section,
            (v_item->>'kind')::public.attachment_kind,
            coalesce(nullif(v_item->>'file_name', ''), v_item->>'external_url', 'file'),
            nullif(v_item->>'storage_path', ''),
            nullif(v_item->>'external_url', ''),
            nullif(v_item->>'mime_type', ''),
            nullif(v_item->>'size_bytes', '')::bigint,
            v_sub);
    v_count := v_count + 1;
  end loop;

  update public.task_revisions set resolved_submission_id = v_sub, resolved_at = now()
   where task_id = p_task and resolved_at is null;

  perform set_config('nthlift.via_rpc', 'on', true);
  update public.tasks set status = case when v_task.revision_count = 0 then 'internal_review' else 'resubmitted' end::public.task_status
   where id = p_task;
  perform set_config('nthlift.via_rpc', '', true);

  perform public.log_activity(p_task, 'work.submitted',
    jsonb_build_object('submission_id', v_sub, 'label', v_label, 'items', v_count));
  perform public.notify_task_managers(p_task, 'work.submitted', 'Work submitted for review',
    public.task_label(p_task) || ' — ' || v_label);
  return v_sub;
end $$;

-- ---------------------------------------------------------------------
-- RPC: review_submission ('approve' | 'revision')
-- ---------------------------------------------------------------------
create or replace function public.review_submission(p_submission uuid, p_decision text, p_feedback text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_sub public.task_submissions;
begin
  select * into v_sub from public.task_submissions where id = p_submission for update;
  if not found then raise exception 'Submission not found'; end if;
  if not public.can_review_task(v_sub.task_id) then
    raise exception 'You cannot review this submission' using errcode = '42501';
  end if;
  if v_sub.status <> 'pending' then
    raise exception 'This submission has already been reviewed';
  end if;
  perform 1 from public.tasks where id = v_sub.task_id for update;
  if p_decision = 'approve' then
    perform public._approve(v_sub.task_id, p_submission, p_feedback);
  elsif p_decision = 'revision' then
    perform public._request_revision(v_sub.task_id, p_submission, p_feedback);
  else
    raise exception 'Unknown decision %', p_decision;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Automations: overdue detection + deadline reminders
-- Run by pg_cron (if available), by /api/cron, and opportunistically by the app.
-- ---------------------------------------------------------------------
create or replace function public.run_scheduled_jobs()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_overdue int := 0;
  v_reminders int := 0;
begin
  for r in
    select id, task_number, title from public.tasks
     where status not in ('draft', 'approved', 'completed')
       and deadline < now() and overdue_notified_at is null
     for update skip locked
  loop
    update public.tasks set overdue_notified_at = now() where id = r.id;
    insert into public.activity_logs (task_id, client_id, actor_id, action, details)
    select r.id, client_id, null, 'task.overdue', '{}'::jsonb from public.tasks where id = r.id;
    perform public.notify_task_assignees(r.id, 'task.overdue', 'Task overdue', '#' || r.task_number || ' ' || r.title, null);
    perform public.notify_task_managers(r.id, 'task.overdue', 'Task overdue', '#' || r.task_number || ' ' || r.title, null);
    v_overdue := v_overdue + 1;
  end loop;

  for r in
    select id, task_number, title, deadline from public.tasks
     where status not in ('draft', 'internal_review', 'resubmitted', 'approved', 'completed')
       and deadline between now() and now() + interval '24 hours'
       and reminder_sent_at is null
     for update skip locked
  loop
    update public.tasks set reminder_sent_at = now() where id = r.id;
    perform public.notify_task_assignees(r.id, 'deadline.reminder', 'Deadline within 24 hours',
      '#' || r.task_number || ' ' || r.title || ' is due ' ||
      to_char(r.deadline at time zone (select timezone from public.company_settings where id = 1), 'DD Mon HH24:MI'), null);
    v_reminders := v_reminders + 1;
  end loop;

  return jsonb_build_object('overdue_flagged', v_overdue, 'reminders_sent', v_reminders);
end $$;

-- ---------------------------------------------------------------------
-- Stats (SECURITY INVOKER: RLS decides what the caller can count)
-- ---------------------------------------------------------------------
create or replace function public.task_stats(
  p_from timestamptz default null, p_to timestamptz default null, p_mine boolean default false)
returns table (
  total bigint, drafts bigint, new_tasks bigint, in_progress bigint, pending_review bigint,
  revision_required bigint, completed bigint, overdue bigint, due_today bigint, assigned_today bigint
) language sql stable security invoker set search_path = public as $$
  with tz as (select coalesce((select timezone from public.company_settings where id = 1), 'Asia/Dubai') as z),
  scoped as (
    select t.* from public.tasks t
     where (not p_mine or exists (select 1 from public.task_assignees a where a.task_id = t.id and a.profile_id = auth.uid()))
  ),
  ranged as (
    select * from scoped
     where (p_from is null or deadline >= p_from) and (p_to is null or deadline < p_to)
  )
  select
    (select count(*) from ranged where status <> 'draft'),
    (select count(*) from ranged where status = 'draft'),
    (select count(*) from ranged where status in ('assigned', 'acknowledged')),
    (select count(*) from ranged where status = 'in_progress'),
    (select count(*) from ranged where status in ('internal_review', 'resubmitted')),
    (select count(*) from ranged where status = 'revision_required'),
    (select count(*) from ranged where status in ('approved', 'completed')),
    (select count(*) from scoped where status not in ('draft', 'approved', 'completed') and deadline < now()),
    (select count(*) from scoped, tz where status not in ('draft', 'approved', 'completed')
        and (deadline at time zone tz.z)::date = (now() at time zone tz.z)::date and deadline >= now()),
    (select count(*) from scoped, tz where assigned_at is not null
        and (assigned_at at time zone tz.z)::date = (now() at time zone tz.z)::date);
$$;

-- ---------------------------------------------------------------------
-- Employee performance (measured from real task records)
-- Period = tasks whose deadline falls inside [p_from, p_to).
-- ---------------------------------------------------------------------
create or replace function public.employee_performance(
  p_from timestamptz default null, p_to timestamptz default null,
  p_category uuid default null, p_client uuid default null, p_profile uuid default null)
returns table (
  profile_id uuid, full_name text, job_title text, role_id text, avatar_url text,
  total_assigned bigint, completed bigint, pending bigint, overdue bigint, in_revision bigint,
  revision_rounds bigint, avg_completion_hours numeric, on_time_pct numeric,
  weighted_output numeric, open_hours numeric, capacity_hours numeric
) language plpgsql stable security definer set search_path = public as $$
declare
  v_all boolean := public.has_permission('tasks.view_all');
begin
  if not (public.has_permission('team.view_workload') or public.has_permission('reports.view')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
  with people as (
    select p.* from public.profiles p
     where p.is_active
       and (p_profile is null or p.id = p_profile)
       and (v_all or p.id = auth.uid() or public.leads_profile(p.id))
  ),
  work as (
    select a.profile_id, t.*, c.complexity_weight,
           coalesce(t.estimated_hours, c.estimated_hours) as est_hours,
           coalesce(t.approved_at, t.completed_at) as done_at
      from public.task_assignees a
      join public.tasks t on t.id = a.task_id
      join public.task_categories c on c.id = t.category_id
     where t.status <> 'draft'
       and (p_category is null or t.category_id = p_category)
       and (p_client is null or t.client_id = p_client)
  ),
  ranged as (
    select * from work
     where (p_from is null or deadline >= p_from) and (p_to is null or deadline < p_to)
  )
  select pe.id, pe.full_name, pe.job_title, pe.role_id, pe.avatar_url,
    (select count(*) from ranged r where r.profile_id = pe.id),
    (select count(*) from ranged r where r.profile_id = pe.id and r.status in ('approved', 'completed')),
    (select count(*) from ranged r where r.profile_id = pe.id and r.status not in ('approved', 'completed')),
    (select count(*) from ranged r where r.profile_id = pe.id and r.status not in ('approved', 'completed') and r.deadline < now()),
    (select count(*) from ranged r where r.profile_id = pe.id and r.status = 'revision_required'),
    (select coalesce(sum(r.revision_count), 0) from ranged r where r.profile_id = pe.id),
    (select round(avg(extract(epoch from (r.done_at - coalesce(r.assigned_at, r.created_at))) / 3600)::numeric, 1)
       from ranged r where r.profile_id = pe.id and r.done_at is not null),
    (select case when count(*) = 0 then null
                 else round(100.0 * count(*) filter (where r.done_at <= r.deadline) / count(*), 1) end
       from ranged r where r.profile_id = pe.id and r.done_at is not null and r.deadline is not null),
    (select coalesce(sum(r.complexity_weight), 0) from ranged r where r.profile_id = pe.id and r.status in ('approved', 'completed')),
    (select coalesce(sum(w.est_hours), 0) from work w where w.profile_id = pe.id and w.status not in ('approved', 'completed')),
    coalesce(pe.weekly_capacity_hours, (select default_weekly_capacity_hours from public.company_settings where id = 1), 40)
  from people pe
  order by pe.full_name;
end $$;

-- ---------------------------------------------------------------------
-- Report data (daily / weekly / monthly) — one JSON payload used by the
-- Reports page and the PDF / Excel / CSV exports.
-- ---------------------------------------------------------------------
create or replace function public.report_data(p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_result jsonb;
begin
  if not public.has_permission('reports.view') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  with vis as (
    select t.*, c.name as category_name, c.complexity_weight, cl.name as client_name,
           coalesce(t.approved_at, t.completed_at) as done_at
      from public.tasks t
      join public.task_categories c on c.id = t.category_id
      left join public.clients cl on cl.id = t.client_id
     where t.status <> 'draft' and public.can_view_task(t.id)
  ),
  done as (select * from vis where done_at >= p_from and done_at < p_to)
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'assigned', (select count(*) from vis where assigned_at >= p_from and assigned_at < p_to),
    'completed', (select count(*) from done),
    'pending', (select count(*) from vis where status not in ('approved', 'completed')),
    'pending_review', (select count(*) from vis where status in ('internal_review', 'resubmitted')),
    'overdue', (select count(*) from vis where status not in ('approved', 'completed') and deadline < now()),
    'revisions', (select count(*) from public.task_revisions r join vis on vis.id = r.task_id
                   where r.created_at >= p_from and r.created_at < p_to),
    'due_in_period', (select count(*) from vis where deadline >= p_from and deadline < p_to),
    'overdue_in_period', (select count(*) from vis where deadline >= p_from and deadline < least(p_to, now())
                           and (done_at is null or done_at > deadline)),
    'on_time_completed', (select count(*) from done where deadline is not null and done_at <= deadline),
    'weighted_output', (select coalesce(sum(complexity_weight), 0) from done),
    'by_category', coalesce((select jsonb_agg(x order by x.completed desc, x.name) from (
        select category_name as name, count(*) filter (where done_at >= p_from and done_at < p_to) as completed,
               count(*) filter (where assigned_at >= p_from and assigned_at < p_to) as assigned
          from vis group by category_name) x where x.completed > 0 or x.assigned > 0), '[]'::jsonb),
    'by_client', coalesce((select jsonb_agg(x order by x.completed desc, x.name) from (
        select coalesce(client_name, 'No client') as name,
               count(*) filter (where done_at >= p_from and done_at < p_to) as completed,
               count(*) filter (where assigned_at >= p_from and assigned_at < p_to) as assigned,
               count(*) filter (where status not in ('approved', 'completed')) as open
          from vis group by coalesce(client_name, 'No client')) x where x.completed > 0 or x.assigned > 0), '[]'::jsonb),
    'by_day', coalesce((select jsonb_agg(x order by x.day) from (
        select to_char((done_at at time zone (select timezone from public.company_settings where id = 1))::date, 'YYYY-MM-DD') as day,
               count(*) as completed
          from done group by 1) x), '[]'::jsonb),
    'assigned_list', coalesce((select jsonb_agg(jsonb_build_object('task_number', task_number, 'title', title,
        'client', client_name, 'category', category_name, 'status', status, 'deadline', deadline) order by assigned_at)
        from vis where assigned_at >= p_from and assigned_at < p_to), '[]'::jsonb),
    'completed_list', coalesce((select jsonb_agg(jsonb_build_object('task_number', task_number, 'title', title,
        'client', client_name, 'category', category_name, 'done_at', done_at, 'deadline', deadline,
        'on_time', deadline is null or done_at <= deadline) order by done_at) from done), '[]'::jsonb),
    'overdue_list', coalesce((select jsonb_agg(jsonb_build_object('task_number', task_number, 'title', title,
        'client', client_name, 'category', category_name, 'status', status, 'deadline', deadline) order by deadline)
        from vis where status not in ('approved', 'completed') and deadline < now()), '[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;

-- ---------------------------------------------------------------------
-- Demo data clean-up (super admin)
-- ---------------------------------------------------------------------
create or replace function public.purge_demo_data()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_tasks int; v_clients int;
begin
  if auth.uid() is not null and not public.has_permission('settings.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  delete from public.tasks where is_demo or client_id in (select id from public.clients where is_demo);
  get diagnostics v_tasks = row_count;
  delete from public.clients where is_demo;
  get diagnostics v_clients = row_count;
  -- demo auth users are removed by scripts/remove-demo.mjs (needs the Auth admin API)
  return jsonb_build_object('tasks_deleted', v_tasks, 'clients_deleted', v_clients);
end $$;

-- ---------------------------------------------------------------------
-- Function privileges: internal helpers are not callable from the API
-- ---------------------------------------------------------------------
revoke execute on function public.log_activity(uuid, text, jsonb, public.task_status, public.task_status, uuid) from public, anon, authenticated;
revoke execute on function public.notify(uuid, text, text, text, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.notify_task_assignees(uuid, text, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.notify_task_managers(uuid, text, text, text, uuid) from public, anon, authenticated;
revoke execute on function public._request_revision(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public._approve(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.user_has_permission(uuid, text) from public, anon;

revoke execute on function public.create_task(jsonb) from public, anon;
revoke execute on function public.assign_draft(uuid) from public, anon;
revoke execute on function public.reassign_task(uuid, uuid, uuid[]) from public, anon;
revoke execute on function public.change_task_status(uuid, public.task_status, text) from public, anon;
revoke execute on function public.submit_work(uuid, text, jsonb) from public, anon;
revoke execute on function public.review_submission(uuid, text, text) from public, anon;
revoke execute on function public.run_scheduled_jobs() from public, anon;
revoke execute on function public.employee_performance(timestamptz, timestamptz, uuid, uuid, uuid) from public, anon;
revoke execute on function public.report_data(timestamptz, timestamptz) from public, anon;
revoke execute on function public.purge_demo_data() from public, anon;

grant execute on function public.create_task(jsonb) to authenticated;
grant execute on function public.assign_draft(uuid) to authenticated;
grant execute on function public.reassign_task(uuid, uuid, uuid[]) to authenticated;
grant execute on function public.change_task_status(uuid, public.task_status, text) to authenticated;
grant execute on function public.submit_work(uuid, text, jsonb) to authenticated;
grant execute on function public.review_submission(uuid, text, text) to authenticated;
grant execute on function public.run_scheduled_jobs() to authenticated, service_role;
grant execute on function public.task_stats(timestamptz, timestamptz, boolean) to authenticated;
grant execute on function public.employee_performance(timestamptz, timestamptz, uuid, uuid, uuid) to authenticated;
grant execute on function public.report_data(timestamptz, timestamptz) to authenticated;
grant execute on function public.purge_demo_data() to authenticated, service_role;
grant execute on function public.has_permission(text) to authenticated;
grant execute on function public.can_view_task(uuid) to authenticated;
grant execute on function public.can_manage_task(uuid) to authenticated;
grant execute on function public.can_review_task(uuid) to authenticated;
