import { requirePermission } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getLookups, listTasks } from '@/lib/data';
import { periodRange, type Period } from '@/lib/dates';
import { MonitoringView, statusesFor, type MonitorProfile, type MonitorRow } from './view';

export const metadata = { title: 'Monitoring' };

export default async function MonitoringPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePermission('tasks.view_all', 'tasks.view_team', 'reviews.approve', 'reports.view');
  const sp = await searchParams;
  const tab = sp.tab === 'employees' ? 'employees' : 'dashboard';
  const period = (sp.period as Period) || 'all';
  const range = periodRange(period, session.tz, { from: sp.from, to: sp.to });
  const supabase = await createClient();

  // every non-draft task the reviewer may see (RLS), with who assigned it and who received it
  let q = supabase.from('tasks')
    .select(`id, status, priority, deadline, assigned_by, assignees:task_assignees(profile_id, is_primary)${sp.assignee ? ', fa:task_assignees!inner(profile_id)' : ''}`)
    .neq('status', 'draft').limit(5000);
  if (sp.assignee) q = q.eq('fa.profile_id', sp.assignee);
  if (sp.by) q = q.eq('assigned_by', sp.by);
  if (sp.priority) q = q.eq('priority', sp.priority);
  if (range.from) q = q.gte('assigned_at', range.from);
  if (range.to) q = q.lt('assigned_at', range.to);
  const sts = statusesFor(sp.status);
  if (sts) q = q.in('status', sts);
  if (sp.status === 'overdue') q = q.lt('deadline', new Date().toISOString());

  // Employees tab: the selected person's own task list
  const selected = tab === 'employees' && sp.employee ? sp.employee : null;
  const [{ data, error }, lookups, profiles, personTasks] = await Promise.all([
    q, getLookups(session.userId),
    supabase.from('profiles').select('id, full_name, avatar_url, job_title, is_active'),
    selected
      ? listTasks({
          assignee: selected, assignedBy: sp.by, priority: sp.priority, status: sp.status,
          assignedFrom: range.from, assignedTo: range.to, pageSize: 200, sort: 'assigned', todayRange: periodRange('today', session.tz),
        })
      : Promise.resolve(null),
  ]);
  if (error) throw new Error(error.message);

  return (
    <MonitoringView
      sp={sp}
      rows={(data ?? []) as unknown as MonitorRow[]}
      profiles={(profiles.data ?? []) as MonitorProfile[]}
      peopleOptions={lookups.people}
      personTasks={personTasks}
    />
  );
}
