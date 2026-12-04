-- Signed-out visitors may call no database functions at all
-- (Supabase grants EXECUTE to anon by default).
revoke execute on all functions in schema public from anon, public;
alter default privileges in schema public revoke execute on functions from anon, public;

-- Trigger functions are never called through the API.
revoke execute on function public.handle_new_user(), public.protect_profile_fields(), public.tasks_before_write(),
  public.tasks_after_write(), public.task_assignees_after_write(), public.task_comments_after_insert(),
  public.task_attachments_guard(), public.task_submissions_guard(), public.clients_after_insert(),
  public.touch_updated_at() from authenticated;
revoke execute on function public.task_label(uuid), public.user_has_permission(uuid, text) from authenticated;

alter function public.touch_updated_at() set search_path = public;
alter function public.task_submissions_guard() set search_path = public;
alter function public.storage_task_id(text) set search_path = public;

-- Signed-in users keep exactly the helpers that row-level security policies call.
grant execute on function public.is_active_user(), public.has_permission(text), public.can_view_task(uuid),
  public.can_manage_task(uuid), public.can_review_task(uuid), public.is_task_assignee(uuid, uuid),
  public.leads_task_assignee(uuid), public.leads_profile(uuid), public.storage_task_id(text),
  public.task_stats(timestamptz, timestamptz, boolean) to authenticated;
