-- =====================================================================
-- NthLift Workspace — Row Level Security
-- Every table is locked down; the API (anon / authenticated keys) only
-- sees rows these policies allow. Workflow writes use RPCs (0002).
-- =====================================================================

alter table public.company_settings enable row level security;
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.clients enable row level security;
alter table public.projects enable row level security;
alter table public.task_categories enable row level security;
alter table public.task_templates enable row level security;
alter table public.tasks enable row level security;
alter table public.task_assignees enable row level security;
alter table public.task_submissions enable row level security;
alter table public.task_revisions enable row level security;
alter table public.task_comments enable row level security;
alter table public.task_attachments enable row level security;
alter table public.notifications enable row level security;
alter table public.activity_logs enable row level security;

-- anon gets nothing
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- ---------------------------------------------------------------------
-- Settings, roles, permissions
-- ---------------------------------------------------------------------
create policy settings_read on public.company_settings for select to authenticated using (public.is_active_user());
create policy settings_write on public.company_settings for update to authenticated
  using (public.has_permission('settings.manage')) with check (public.has_permission('settings.manage'));

create policy roles_read on public.roles for select to authenticated using (true);
create policy roles_write on public.roles for all to authenticated
  using (public.has_permission('permissions.manage')) with check (public.has_permission('permissions.manage'));

create policy permissions_read on public.permissions for select to authenticated using (true);

create policy role_permissions_read on public.role_permissions for select to authenticated using (true);
create policy role_permissions_write on public.role_permissions for all to authenticated
  using (public.has_permission('permissions.manage') and role_id <> 'super_admin')
  with check (public.has_permission('permissions.manage') and role_id <> 'super_admin');

-- ---------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------
create policy profiles_read on public.profiles for select to authenticated using (public.is_active_user());
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy profiles_update_admin on public.profiles for update to authenticated
  using (public.has_permission('users.manage')) with check (public.has_permission('users.manage'));
-- profiles are created by the auth trigger and deleted with the auth user (service role)

create policy teams_read on public.teams for select to authenticated using (public.is_active_user());
create policy teams_write on public.teams for all to authenticated
  using (public.has_permission('users.manage')) with check (public.has_permission('users.manage'));
create policy team_members_read on public.team_members for select to authenticated using (public.is_active_user());
create policy team_members_write on public.team_members for all to authenticated
  using (public.has_permission('users.manage')) with check (public.has_permission('users.manage'));

-- ---------------------------------------------------------------------
-- Clients & projects: managers see all; others only clients they work on
-- ---------------------------------------------------------------------
create policy clients_read on public.clients for select to authenticated using (
  public.has_permission('tasks.view_all')
  or public.has_permission('clients.manage')
  or account_manager_id = (select auth.uid())
  or exists (select 1 from public.tasks t where t.client_id = clients.id)   -- tasks RLS applies here
);
create policy clients_insert on public.clients for insert to authenticated
  with check (public.has_permission('clients.manage'));
create policy clients_update on public.clients for update to authenticated
  using (public.has_permission('clients.manage')) with check (public.has_permission('clients.manage'));
create policy clients_delete on public.clients for delete to authenticated
  using (public.has_permission('clients.manage') and public.has_permission('tasks.delete'));

create policy projects_read on public.projects for select to authenticated
  using (exists (select 1 from public.clients c where c.id = projects.client_id));
create policy projects_write on public.projects for all to authenticated
  using (public.has_permission('clients.manage')) with check (public.has_permission('clients.manage'));

-- ---------------------------------------------------------------------
-- Categories & templates
-- ---------------------------------------------------------------------
create policy categories_read on public.task_categories for select to authenticated using (public.is_active_user());
create policy categories_write on public.task_categories for all to authenticated
  using (public.has_permission('categories.manage')) with check (public.has_permission('categories.manage'));

create policy templates_read on public.task_templates for select to authenticated using (public.is_active_user());
create policy templates_write on public.task_templates for all to authenticated
  using (public.has_permission('templates.manage')) with check (public.has_permission('templates.manage'));

-- ---------------------------------------------------------------------
-- Tasks
-- inserts go through create_task(); status through change_task_status()
-- (enforced by trigger); other edits need manage rights.
-- ---------------------------------------------------------------------
create policy tasks_read on public.tasks for select to authenticated using (public.can_view_task(id));
create policy tasks_update on public.tasks for update to authenticated
  using (public.can_manage_task(id)) with check (public.can_manage_task(id));
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.has_permission('tasks.delete'));

create policy assignees_read on public.task_assignees for select to authenticated using (public.can_view_task(task_id));
-- writes only via create_task / reassign_task (no insert/update/delete policies)

create policy submissions_read on public.task_submissions for select to authenticated using (public.can_view_task(task_id));
create policy revisions_read on public.task_revisions for select to authenticated using (public.can_view_task(task_id));

-- ---------------------------------------------------------------------
-- Comments: internal notes are manager-only
-- ---------------------------------------------------------------------
create policy comments_read on public.task_comments for select to authenticated using (
  public.can_view_task(task_id)
  and (not is_internal or public.has_permission('reviews.approve') or author_id = (select auth.uid()))
);
create policy comments_insert on public.task_comments for insert to authenticated with check (
  author_id = (select auth.uid())
  and public.can_view_task(task_id)
  and kind in ('comment', 'feedback', 'clarification')
  and (kind <> 'feedback' or public.has_permission('reviews.approve'))
  and (not is_internal or public.has_permission('reviews.approve'))
);
create policy comments_update_own on public.task_comments for update to authenticated
  using (author_id = (select auth.uid()) and kind in ('comment', 'clarification'))
  with check (author_id = (select auth.uid()));
create policy comments_delete on public.task_comments for delete to authenticated
  using ((author_id = (select auth.uid()) and kind in ('comment', 'clarification')) or public.has_permission('tasks.edit_any'));

-- ---------------------------------------------------------------------
-- Attachments (reference / working files; submissions use submit_work)
-- ---------------------------------------------------------------------
create policy attachments_read on public.task_attachments for select to authenticated using (public.can_view_task(task_id));
create policy attachments_insert on public.task_attachments for insert to authenticated with check (
  uploaded_by = (select auth.uid())
  and public.can_view_task(task_id)
  and submission_id is null
  and (section in ('reference', 'working') or public.can_manage_task(task_id))
);
create policy attachments_delete on public.task_attachments for delete to authenticated using (
  (uploaded_by = (select auth.uid()) and submission_id is null) or public.can_manage_task(task_id)
);

-- ---------------------------------------------------------------------
-- Notifications: own only; created by triggers
-- ---------------------------------------------------------------------
create policy notifications_read on public.notifications for select to authenticated
  using (recipient_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated
  using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));
create policy notifications_delete on public.notifications for delete to authenticated
  using (recipient_id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- Activity log: read-only; task timeline for anyone who can see the task
-- ---------------------------------------------------------------------
create policy activity_read on public.activity_logs for select to authenticated using (
  public.has_permission('activity.view')
  or (task_id is not null and public.can_view_task(task_id))
);

-- Column-level hardening: notifications may only have read_at changed by users
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;
-- activity log is append-only from triggers
revoke insert, update, delete on public.activity_logs from authenticated;
revoke insert, update, delete on public.task_assignees from authenticated;
revoke insert, update, delete on public.task_submissions from authenticated;
revoke insert, update, delete on public.task_revisions from authenticated;
revoke insert on public.tasks from authenticated;
revoke insert, delete on public.company_settings from authenticated;
revoke insert, delete on public.profiles from authenticated;
-- tasks: workflow stamps are system-managed
revoke update on public.tasks from authenticated;
grant update (title, client_id, project_id, category_id, priority, deadline, instructions,
              description, notes, custom_fields, estimated_hours) on public.tasks to authenticated;

-- ---------------------------------------------------------------------
-- Realtime (Supabase): publish tables the UI listens to
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.tasks, public.notifications,
      public.task_comments, public.task_submissions, public.task_assignees;
  end if;
end $$;
