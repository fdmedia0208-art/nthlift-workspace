-- =====================================================================
-- NthLift Workspace — Storage buckets, storage policies, scheduled jobs
-- Requires Supabase (storage schema). pg_cron is optional.
-- =====================================================================

-- Private bucket for task files. Path convention: <task_id>/<section>/<uuid>-<filename>
insert into storage.buckets (id, name, public, file_size_limit)
values ('task-files', 'task-files', false, 52428800)         -- 50 MB (Supabase Free cap); raise on paid plans
on conflict (id) do nothing;

-- Public bucket for logos (company + clients) and avatars
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', true, 5242880, array['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'])
on conflict (id) do nothing;

create or replace function public.storage_task_id(p_name text)
returns uuid language plpgsql immutable as $$
begin
  return split_part(p_name, '/', 1)::uuid;
exception when others then
  return null;
end $$;

create policy "task files: read if task visible" on storage.objects for select to authenticated
  using (bucket_id = 'task-files' and public.can_view_task(public.storage_task_id(name)));

create policy "task files: upload if task visible" on storage.objects for insert to authenticated
  with check (bucket_id = 'task-files' and public.can_view_task(public.storage_task_id(name)));

create policy "task files: delete own unlocked" on storage.objects for delete to authenticated
  using (bucket_id = 'task-files'
         and (owner = (select auth.uid()) or public.can_manage_task(public.storage_task_id(name)))
         and not exists (select 1 from public.task_attachments a
                         join public.task_submissions s on s.id = a.submission_id
                         where a.storage_path = objects.name and s.is_locked));

create policy "branding: public read" on storage.objects for select to public
  using (bucket_id = 'branding');
create policy "branding: managers upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'branding'
              and (public.has_permission('clients.manage') or public.has_permission('settings.manage')
                   or (split_part(name, '/', 1) = 'avatars' and split_part(name, '/', 2) = (select auth.uid())::text)));
create policy "branding: managers update" on storage.objects for update to authenticated
  using (bucket_id = 'branding' and (public.has_permission('clients.manage') or public.has_permission('settings.manage')
         or (split_part(name, '/', 1) = 'avatars' and split_part(name, '/', 2) = (select auth.uid())::text)));

-- Scheduled jobs every 15 minutes (overdue flags + 24h deadline reminders).
-- If pg_cron is not enabled, use the /api/cron endpoint (vercel.json) instead.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('nthlift-scheduled-jobs', '*/15 * * * *', 'select public.run_scheduled_jobs()');
  end if;
exception when others then
  raise notice 'pg_cron not scheduled: %', sqlerrm;
end $$;
