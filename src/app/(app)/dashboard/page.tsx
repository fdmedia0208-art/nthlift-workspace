import Link from 'next/link';
import { AlertTriangle, CalendarClock, CheckCircle2, ClipboardCheck, Flame, Inbox, Layers, Loader, RotateCcw, Sparkles } from 'lucide-react';
import { requireSession, can, type Session } from '@/lib/session';
import { getPerformance, getRecentActivity, getStats, listTasks } from '@/lib/data';
import { createClient } from '@/lib/supabase/server';
import { periodRange, timeAgo, type Period } from '@/lib/dates';
import { ACTIVITY_LABELS, STATUS_META } from '@/lib/constants';
import { Avatar, Card, CardHeader, EmptyState, PageHeader } from '@/components/ui/primitives';
import { StatTile, PeriodFilter, WorkloadBar } from '@/components/dashboard-bits';
import { HBarChart } from '@/components/charts';
import { TaskCard } from '@/components/tasks/task-views';
import { DeleteTaskButton } from '@/components/tasks/delete-task-button';
import { DeadlineBadge, PriorityBadge } from '@/components/task-badges';
import type { TaskListItem } from '@/lib/types';
import { PushPrompt } from '@/components/push-notifications';
import { InstallPrompt } from '@/components/install-app';

export const metadata = { title: 'Dashboard' };

type SP = Promise<Record<string, string | undefined>>;

export default async function DashboardPage({ searchParams }: { searchParams: SP }) {
  const session = await requireSession();
  const sp = await searchParams;
  // overdue detection + 24h reminders (idempotent; also runs via pg_cron / Vercel Cron)
  const supabase = await createClient();
  await supabase.rpc('run_scheduled_jobs');

  const isOverview = can(session, 'tasks.view_all') || can(session, 'tasks.view_team');
  return isOverview ? <ManagerDashboard session={session} sp={sp} /> : <EmployeeDashboard session={session} />;
}

/* ====================================================================== manager */
async function ManagerDashboard({ session, sp }: { session: Session; sp: Record<string, string | undefined> }) {
  const period = (sp.period as Period) || 'month';
  const range = periodRange(period, session.tz, { from: sp.from, to: sp.to });
  const today = periodRange('today', session.tz);
  const canPerf = can(session, 'team.view_workload') || can(session, 'reports.view');
  const nowIso = new Date().toISOString();

  const [stats, dueToday, overdue, review, urgent, recent, activity, perf] = await Promise.all([
    getStats(range.from, range.to),
    listTasks({ status: 'today', todayRange: today, pageSize: 6 }),
    listTasks({ status: 'overdue', pageSize: 6 }),
    listTasks({ status: 'review', pageSize: 6, sort: 'deadline' }),
    listTasks({ status: 'open', priority: 'urgent', pageSize: 6 }),
    (async () => {
      const s = await createClient();
      const { data } = await s.from('tasks').select('id, task_number, title, status, priority, deadline, assigned_at')
        .not('assigned_at', 'is', null).order('assigned_at', { ascending: false }).limit(6);
      return data ?? [];
    })(),
    getRecentActivity(12),
    canPerf ? getPerformance({ from: range.from, to: range.to }) : Promise.resolve([]),
  ]);

  const chart = [
    { name: STATUS_META.assigned.label + ' / Ack.', value: stats.new_tasks },
    { name: STATUS_META.in_progress.label, value: stats.in_progress },
    { name: 'Pending Review', value: stats.pending_review },
    { name: STATUS_META.revision_required.label, value: stats.revision_required },
    { name: 'Approved / Done', value: stats.completed },
  ];
  const periodLabel = { today: 'due today', week: 'due this week', month: 'due this month', all: 'all time', custom: 'in range' }[period] ?? '';

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Good ${greeting(session.tz)}, ${session.profile.full_name.split(' ')[0]}`}
        description={`Workspace overview · counts are for tasks ${periodLabel}; overdue and due-today are live.`}
        actions={<PeriodFilter value={period} />}
      />
      <InstallPrompt />
      <PushPrompt />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Total tasks" value={stats.total} href="/tasks" icon={<Layers className="h-4 w-4" />} sub={stats.drafts ? `+ ${stats.drafts} draft${stats.drafts > 1 ? 's' : ''}` : undefined} />
        <StatTile label="New tasks" value={stats.new_tasks} href="/tasks?status=assigned" icon={<Inbox className="h-4 w-4" />} tone="info" sub={`${stats.assigned_today} assigned today`} />
        <StatTile label="In progress" value={stats.in_progress} href="/tasks?status=in_progress" icon={<Loader className="h-4 w-4" />} />
        <StatTile label="Pending review" value={stats.pending_review} href="/review" icon={<ClipboardCheck className="h-4 w-4" />} tone={stats.pending_review ? 'warning' : 'default'} />
        <StatTile label="Revision required" value={stats.revision_required} href="/tasks?status=revision_required" icon={<RotateCcw className="h-4 w-4" />} />
        <StatTile label="Completed" value={stats.completed} href="/tasks?status=done" icon={<CheckCircle2 className="h-4 w-4" />} tone="success" />
        <StatTile label="Overdue" value={stats.overdue} href="/tasks?status=overdue" icon={<AlertTriangle className="h-4 w-4" />} tone={stats.overdue ? 'danger' : 'default'} />
        <StatTile label="Due today" value={stats.due_today} href="/tasks?status=today" icon={<CalendarClock className="h-4 w-4" />} tone={stats.due_today ? 'warning' : 'default'} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader title="Today’s priorities" description="What needs attention right now" />
          <div className="grid gap-px bg-slate-100 sm:grid-cols-2">
            <PriorityList title="Overdue" tone="danger" tasks={overdue.rows} tz={session.tz} more={overdue.count} href="/tasks?status=overdue" />
            <PriorityList title="Due today" tone="warning" tasks={dueToday.rows} tz={session.tz} more={dueToday.count} href="/tasks?status=today" />
            <PriorityList title="Waiting for approval" tone="info" tasks={review.rows} tz={session.tz} more={review.count} href="/review" />
            <PriorityList title="Urgent & open" tone="danger" icon={<Flame className="h-3.5 w-3.5" />} tasks={urgent.rows} tz={session.tz} more={urgent.count} href="/tasks?priority=urgent&status=open" />
          </div>
          <div className="border-t border-border px-5 py-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-500 uppercase"><Sparkles className="h-3.5 w-3.5" /> Recently assigned</div>
            {recent.length === 0 ? <p className="text-sm text-slate-500">Nothing assigned yet.</p> : (
              <ul className="space-y-1.5">
                {recent.map((t: { id: string; task_number: number; title: string; assigned_at: string }) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 text-sm">
                    <DeleteTaskButton task={t} size="sm" className="-ml-1.5 -mr-1.5" />
                    <Link href={`/tasks/${t.id}`} className="min-w-0 flex-1 truncate text-slate-800 hover:text-navy-800"><span className="mr-1.5 font-mono text-xs text-slate-400">#{t.task_number}</span>{t.title}</Link>
                    <span className="shrink-0 text-xs text-slate-400">{timeAgo(t.assigned_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Task overview" description={`Tasks ${periodLabel} by stage`} />
            <div className="px-3 py-3"><HBarChart data={chart} /></div>
          </Card>
          <Card>
            <CardHeader title="Recent activity" action={can(session, 'activity.view') ? <Link href="/settings/activity" className="text-xs font-medium text-navy-700 hover:underline">Full log</Link> : undefined} />
            <ul className="divide-y divide-slate-100">
              {activity.length === 0 && <li className="px-5 py-6 text-center text-sm text-slate-500">No activity yet.</li>}
              {activity.map((a) => (
                <li key={a.id} className="flex gap-3 px-5 py-2.5">
                  <Avatar name={a.actor?.full_name ?? 'System'} src={a.actor?.avatar_url} size={24} className="mt-0.5 ring-0" />
                  <div className="min-w-0 flex-1 text-sm">
                    <span className="font-medium text-slate-900">{a.actor?.full_name ?? 'System'}</span>{' '}
                    <span className="text-slate-600">
                      {a.action === 'status.changed' && a.to_status ? <>moved to <b className="font-medium text-slate-800">{STATUS_META[a.to_status].label}</b></> : ACTIVITY_LABELS[a.action] ?? a.action}
                    </span>
                    {a.task && <Link href={`/tasks/${a.task.id}`} className="block truncate text-xs text-navy-700 hover:underline">#{a.task.task_number} {a.task.title}</Link>}
                  </div>
                  <span className="shrink-0 text-xs text-slate-400">{timeAgo(a.created_at)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      {canPerf && (
        <Card>
          <CardHeader title="Employee performance" description="From actual task records and deadlines for the selected period" action={<Link href="/team" className="text-xs font-medium text-navy-700 hover:underline">Team details</Link>} />
          {perf.length === 0 ? <EmptyState title="No team members yet" /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-border text-left text-xs text-slate-500">
                  <th className="px-5 py-2 font-medium">Employee</th><th className="px-3 py-2 font-medium">Assigned</th><th className="px-3 py-2 font-medium">Completed</th>
                  <th className="px-3 py-2 font-medium">Overdue</th><th className="px-3 py-2 font-medium">On-time</th><th className="px-3 py-2 font-medium">Workload</th>
                </tr></thead>
                <tbody>
                  {perf.filter((p) => p.total_assigned > 0 || p.open_hours > 0).slice(0, 8).map((p) => {
                    const load = p.capacity_hours ? Math.round((p.open_hours / p.capacity_hours) * 100) : 0;
                    return (
                      <tr key={p.profile_id} className="border-b border-slate-100 last:border-0">
                        <td className="px-5 py-2.5"><Link href={`/tasks?assignee=${p.profile_id}`} className="flex items-center gap-2 font-medium text-slate-900 hover:text-navy-800"><Avatar name={p.full_name} src={p.avatar_url} size={24} className="ring-0" />{p.full_name}</Link></td>
                        <td className="px-3 py-2.5 tabular-nums">{p.total_assigned}</td>
                        <td className="px-3 py-2.5 tabular-nums">{p.completed}</td>
                        <td className={`px-3 py-2.5 tabular-nums ${p.overdue ? 'font-semibold text-red-600' : ''}`}>{p.overdue}</td>
                        <td className="px-3 py-2.5 tabular-nums">{p.on_time_pct === null ? '—' : `${p.on_time_pct}%`}</td>
                        <td className="w-48 px-3 py-2.5"><WorkloadBar pct={load} hours={p.open_hours} capacity={p.capacity_hours} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {perf.every((p) => p.total_assigned === 0 && p.open_hours === 0) && <p className="px-5 py-6 text-center text-sm text-slate-500">No assigned work in this period.</p>}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function greeting(tz: string) {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: tz }).format(new Date()));
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
}

function PriorityList({ title, tasks, tz, more, href, tone, icon }: {
  title: string; tasks: TaskListItem[]; tz: string; more: number; href: string; tone: 'danger' | 'warning' | 'info'; icon?: React.ReactNode;
}) {
  const dot = { danger: 'bg-red-500', warning: 'bg-amber-500', info: 'bg-navy-600' }[tone];
  return (
    <div className="bg-white px-5 py-4">
      <div className="mb-2.5 flex items-center justify-between">
        <span className="flex items-center gap-2 text-xs font-semibold text-slate-600 uppercase"><span className={`h-2 w-2 rounded-full ${dot}`} />{icon}{title}<span className="font-normal text-slate-400">{more}</span></span>
        {more > tasks.length && <Link href={href} className="text-xs font-medium text-navy-700 hover:underline">View all</Link>}
      </div>
      {tasks.length === 0 ? <p className="text-sm text-slate-400">Nothing here</p> : (
        <ul className="space-y-2">
          {tasks.slice(0, 4).map((t) => (
            <li key={t.id} className="-mx-2 flex items-start gap-1">
              <DeleteTaskButton task={t} size="sm" className="mt-1.5" />
              <Link href={`/tasks/${t.id}`} className="block min-w-0 flex-1 rounded-lg px-2 py-1.5 hover:bg-slate-50">
                <div className="truncate text-sm font-medium text-slate-800">{t.title}</div>
                <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                  <DeadlineBadge deadline={t.deadline} status={t.status} tz={tz} />
                  {t.priority === 'urgent' || t.priority === 'high' ? <PriorityBadge priority={t.priority} /> : null}
                  <span className="truncate">{t.assignees.find((a) => a.is_primary)?.profile?.full_name}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ====================================================================== employee */
async function EmployeeDashboard({ session }: { session: Session }) {
  const week = periodRange('week', session.tz);
  const today = periodRange('today', session.tz);
  const me = session.userId;
  const [stats, focus, revision, upcoming, completedWeek, perf] = await Promise.all([
    getStats(null, null, true),
    listTasks({ assignee: me, status: 'open', pageSize: 50, sort: 'deadline' }),
    listTasks({ assignee: me, status: 'revision_required', pageSize: 10 }),
    listTasks({ assignee: me, status: 'upcoming', pageSize: 6 }),
    (async () => {
      const s = await createClient();
      const { count } = await s.from('tasks').select('id, task_assignees!inner(profile_id)', { count: 'exact', head: true })
        .eq('task_assignees.profile_id', me).in('status', ['approved', 'completed']).gte('approved_at', week.from!).lt('approved_at', week.to!);
      return count ?? 0;
    })(),
    getMyWorkload(session),
  ]);
  const now = Date.now();
  const overdue = focus.rows.filter((t) => t.deadline && new Date(t.deadline).getTime() < now);
  const dueToday = focus.rows.filter((t) => t.deadline && t.deadline >= (today.from ?? '') && t.deadline < (today.to ?? '') && new Date(t.deadline).getTime() >= now);
  const submitted = focus.rows.filter((t) => t.status === 'internal_review' || t.status === 'resubmitted');
  const inProgress = focus.rows.filter((t) => t.status === 'in_progress');
  const seen = new Set([...overdue, ...dueToday].map((t) => t.id));
  const attention = [...overdue, ...dueToday, ...revision.rows.filter((r) => !seen.has(r.id))];
  const attentionIds = new Set(attention.map((t) => t.id));

  return (
    <div className="space-y-6">
      <PageHeader title={`Good ${greeting(session.tz)}, ${session.profile.full_name.split(' ')[0]}`} description="Your work at a glance." />
      <InstallPrompt />
      <PushPrompt />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatTile label="My open tasks" value={focus.count} href="/my-tasks" tone="info" />
        <StatTile label="Assigned today" value={stats.assigned_today} href="/my-tasks" />
        <StatTile label="In progress" value={inProgress.length} href="/my-tasks?status=in_progress" />
        <StatTile label="Due today" value={dueToday.length} href="/my-tasks?filter=today" tone={dueToday.length ? 'warning' : 'default'} />
        <StatTile label="Overdue" value={overdue.length} href="/my-tasks?filter=overdue" tone={overdue.length ? 'danger' : 'default'} />
        <StatTile label="Upcoming" value={upcoming.count} href="/my-tasks?filter=upcoming" />
        <StatTile label="Submitted for review" value={submitted.length} href="/my-tasks?status=review" />
        <StatTile label="Revision required" value={revision.count} href="/my-tasks?status=revision_required" tone={revision.count ? 'warning' : 'default'} />
        <StatTile label="Completed this week" value={completedWeek} href="/my-tasks?filter=completed" tone="success" />
        <div className="card px-4 py-3.5">
          <div className="mb-2 text-[13px] font-medium text-slate-500">My workload</div>
          <WorkloadBar pct={perf.pct} hours={perf.hours} capacity={perf.capacity} />
        </div>
      </div>

      <section>
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Needs your attention</h2>
        {attention.length === 0 ? (
          <Card><EmptyState icon={<CheckCircle2 className="h-5 w-5" />} title="Nothing urgent" description="No overdue, due-today or revision tasks. Nice work." /></Card>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">{attention.slice(0, 8).map((t) => <TaskCard key={t.id} task={t} />)}</div>
        )}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Upcoming deadlines</h2>
          <Link href="/my-tasks?filter=upcoming" className="text-xs font-medium text-navy-700 hover:underline">All my tasks</Link>
        </div>
        {upcoming.rows.length === 0 ? <Card><EmptyState title="No upcoming deadlines" /></Card> : (
          <div className="grid gap-3 lg:grid-cols-2">{upcoming.rows.filter((t) => !attentionIds.has(t.id)).slice(0, 6).map((t) => <TaskCard key={t.id} task={t} />)}</div>
        )}
      </section>
    </div>
  );
}

async function getMyWorkload(session: Session) {
  const s = await createClient();
  const { data } = await s.from('tasks')
    .select('estimated_hours, category:task_categories(estimated_hours), task_assignees!inner(profile_id)')
    .eq('task_assignees.profile_id', session.userId)
    .not('status', 'in', '(draft,approved,completed)');
  const hours = (data ?? []).reduce((sum: number, t: { estimated_hours: number | null; category: { estimated_hours: number } | { estimated_hours: number }[] | null }) => {
    const cat = Array.isArray(t.category) ? t.category[0] : t.category;
    return sum + Number(t.estimated_hours ?? cat?.estimated_hours ?? 0);
  }, 0);
  const capacity = Number(session.profile.weekly_capacity_hours ?? session.settings.default_weekly_capacity_hours ?? 40);
  return { hours: Math.round(hours * 10) / 10, capacity, pct: capacity ? Math.round((hours / capacity) * 100) : 0 };
}
