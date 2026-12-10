-- create_task now also accepts project_links[{url,name}] (Quick Assign / Bulk Assign)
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

  -- Project files: links to the raw material to work from (e.g. Drive folders of photos / videos)
  for v_link in select * from jsonb_array_elements(coalesce(p->'project_links', '[]'::jsonb)) loop
    if coalesce(v_link->>'url', '') <> '' then
      insert into public.task_attachments (task_id, uploaded_by, section, kind, file_name, external_url)
      values (v_id, v_uid, 'project', 'link',
              coalesce(nullif(v_link->>'name', ''), v_link->>'url'), v_link->>'url');
    end if;
  end loop;

  return v_id;
end $$;
