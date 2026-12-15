-- Assignment tracking: every task keeps who assigned it (Assigned By) and who received it (Assigned To).
--
-- Already in place before this migration:
--   tasks.assigned_by / tasks.assigned_at   set by create_task / assign_task from auth.uid()
--   task_assignees.assigned_by / assigned_at  who gave each person the task
--   tasks.completed_at / approved_at        stamped by the workflow
--   No user can write these columns directly (column-level grants); only the workflow functions can.
--
-- This migration:
--   1. Fills in Assigned By / assigned date for any older task that is missing them.
--   2. Makes Assigned By and the assignment date permanent once set (a reassignment is
--      recorded on the new person's task_assignees row and in the activity log instead).
--   3. Lets people see the tasks they assigned, even if they did not create them.
--   4. Indexes for the Assigned Tasks and monitoring views.

-- 1. backfill (only rows that are missing something; existing values are left alone)
alter table public.tasks disable trigger trg_tasks_touch;
update public.tasks
   set assigned_by = coalesce(assigned_by, created_by),
       assigned_at = coalesce(assigned_at, created_at)
 where status <> 'draft' and (assigned_by is null or assigned_at is null);
alter table public.tasks enable trigger trg_tasks_touch;

update public.task_assignees ta
   set assigned_by = coalesce(t.assigned_by, t.created_by)
  from public.tasks t
 where t.id = ta.task_id and ta.assigned_by is null;

-- 2. Assigned By / assigned date can be set once and never changed afterwards
create or replace function public.tasks_keep_assignment()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.assigned_by is not null and new.assigned_by is distinct from old.assigned_by then
    new.assigned_by := old.assigned_by;
  end if;
  if old.assigned_at is not null and new.assigned_at is distinct from old.assigned_at then
    new.assigned_at := old.assigned_at;
  end if;
  return new;
end $$;
revoke execute on function public.tasks_keep_assignment() from public, anon, authenticated;

drop trigger if exists trg_tasks_keep_assignment on public.tasks;
-- runs after trg_tasks_before_write (triggers fire in name order), so it has the final say
create trigger trg_tasks_keep_assignment before update on public.tasks
  for each row execute function public.tasks_keep_assignment();

-- 3. people can always see the tasks they assigned (or reassigned to someone)
create or replace function public.can_view_task(p_task uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_active_user() and (
    public.has_permission('tasks.view_all')
    or public.is_task_assignee(p_task)
    or exists (select 1 from public.tasks t where t.id = p_task and (t.created_by = auth.uid() or t.assigned_by = auth.uid()))
    or exists (select 1 from public.task_assignees ta where ta.task_id = p_task and ta.assigned_by = auth.uid())
    or (public.has_permission('tasks.view_team') and public.leads_task_assignee(p_task))
  );
$$;

-- 4. indexes
create index if not exists tasks_assigned_by_idx on public.tasks (assigned_by, assigned_at desc);
create index if not exists task_assignees_assigned_by_idx on public.task_assignees (assigned_by);
create index if not exists tasks_assigned_at_idx on public.tasks (assigned_at desc);
