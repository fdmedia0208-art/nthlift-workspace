import Link from 'next/link';
import { ArrowRight, Send, UserRound, Users } from 'lucide-react';
import { OPEN_STATUSES, STATUS_GROUPS, statusGroup, type StatusGroup } from '@/lib/constants';
import type { TaskListItem, TaskPriority, TaskStatus } from '@/lib/types';
import { Avatar, Card, CardHeader, EmptyState, PageHeader } from '@/components/ui/primitives';
import { StatTile } from '@/components/dashboard-bits';
import { SegmentedLinks, TaskTable } from '@/components/tasks/task-views';
import { cn } from '@/lib/utils';
import { MonitoringFilters } from './filters';


export type MonitorRow = {
  id: string; status: TaskStatus; priority: TaskPriority; deadline: string | null; assigned_by: string | null;
  assignees: { profile_id: string; is_primary: boolean }[];
};
type Counts = { total: number; pending: number; progress: number; review: number; completed: number; overdue: number };
const zero = (): Counts => ({ total: 0, pending: 0, progress: 0, review: 0, completed: 0, overdue: 0 });
const GROUPS: StatusGroup[] = ['pending', 'progress', 'review', 'completed'];

function add(c: Counts, r: MonitorRow, now: number) {
  c.total++;
  const g = statusGroup(r.status);
  if (g) c[g]++;
  if (OPEN_STATUSES.includes(r.status) && r.deadline && new Date(r.deadline).getTime() < now) c.overdue++;
}

export function statusesFor(s?: string): TaskStatus[] | null {
  if (s === 'pending') return STATUS_GROUPS.pending.statuses;
  if (s === 'progress') return STATUS_GROUPS.progress.statuses;
  if (s === 'review') return STATUS_GROUPS.review.statuses;
  if (s === 'done') return STATUS_GROUPS.completed.statuses;
  if (s === 'overdue') return OPEN_STATUSES;
  return null;
}

/** Stacked bar: Pending / In progress / Under review / Completed */
function Split({ c, className }: { c: Counts; className?: string }) {
  if (!c.total) return <div className={cn('h-2 rounded-full bg-slate-100', className)} />;
  return (
    <div className={cn('flex h-2 overflow-hidden rounded-full bg-slate-100', className)}
      title={GROUPS.map((g) => `${STATUS_GROUPS[g].label}: ${c[g]}`).join(' · ')}>
      {GROUPS.map((g) => c[g] > 0 && (
        <span key={g} style={{ width: `${(c[g] / c.total) * 100}%`, background: STATUS_GROUPS[g].hex }} className="h-full border-r-2 border-white last:border-r-0" />
      ))}
    </div>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
      {GROUPS.map((g) => (
        <span key={g} className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: STATUS_GROUPS[g].hex }} />{STATUS_GROUPS[g].label}</span>
      ))}
    </div>
  );
}

export type MonitorProfile = { id: string; full_name: string; avatar_url: string | null; job_title: string | null; is_active: boolean };

/** Monitoring screen (Dashboard / Employees tabs) — pure rendering of already-loaded rows. */
export function MonitoringView({ sp, rows, profiles, peopleOptions, personTasks }: {
  sp: Record<string, string | undefined>;
  rows: MonitorRow[];
  profiles: MonitorProfile[];
  peopleOptions: { id: string; full_name: string }[];
  personTasks: { rows: TaskListItem[]; count: number } | null;
}) {
  const tab = sp.tab === 'employees' ? 'employees' : 'dashboard';
  const people = new Map(profiles.map((p) => [p.id, p]));
  const now = Date.now();

  const totals = zero();
  const byEmployee = new Map<string, Counts>();
  const byAssigner = new Map<string, Counts & { people: Set<string> }>();
  for (const r of rows) {
    add(totals, r, now);
    for (const a of r.assignees) {
      if (sp.assignee && a.profile_id !== sp.assignee) continue;
      const c = byEmployee.get(a.profile_id) ?? zero();
      add(c, r, now); byEmployee.set(a.profile_id, c);
    }
    const key = r.assigned_by ?? 'unknown';
    const c = byAssigner.get(key) ?? { ...zero(), people: new Set<string>() };
    add(c, r, now);
    for (const a of r.assignees) c.people.add(a.profile_id);
    byAssigner.set(key, c);
  }
  const employees = [...byEmployee.entries()].sort((a, b) => b[1].total - a[1].total);
  const assigners = [...byAssigner.entries()].sort((a, b) => b[1].total - a[1].total);
  const keep = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]);
    for (const [k, v] of Object.entries(extra)) { if (v === null) p.delete(k); else p.set(k, v); }
    return `/monitoring?${p}`;
  };
  const statusHref = (s: string | null) => keep({ status: s });
  const name = (id: string) => people.get(id)?.full_name ?? 'Former member';

  const selected = tab === 'employees' && sp.employee ? sp.employee : null;
  const selCounts = selected ? byEmployee.get(selected) ?? zero() : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Monitoring"
        description="Who is assigning work, who is receiving it, and how it is progressing — recorded automatically from each task."
        actions={<SegmentedLinks param="tab" value={tab === 'dashboard' ? '' : 'employees'} items={[{ value: '', label: 'Dashboard' }, { value: 'employees', label: 'Employees' }]} />}
      />
      <MonitoringFilters people={peopleOptions} showAssignee={tab === 'dashboard'} />

      {tab === 'dashboard' ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            <StatTile label="Total assigned" value={totals.total} href={statusHref(null)} />
            <StatTile label="Completed" value={totals.completed} href={statusHref('done')} tone="success" />
            <StatTile label="In progress" value={totals.progress} href={statusHref('progress')} tone="info" />
            <StatTile label="Under review" value={totals.review} href={statusHref('review')} tone="warning" />
            <StatTile label="Pending" value={totals.pending} href={statusHref('pending')} tone="info" />
            <StatTile label="Overdue" value={totals.overdue} href={statusHref('overdue')} tone={totals.overdue ? 'danger' : 'default'} />
          </div>

          <Legend />
          <div className="-mt-3 grid gap-5 xl:grid-cols-2">
            <Card>
              <CardHeader title={<span className="inline-flex items-center gap-1.5"><UserRound className="h-4 w-4 text-slate-400" /> Assigned to — by employee</span>}
                description="Tasks each person has received" />
              {employees.length === 0 ? <EmptyState icon={<Users className="h-5 w-5" />} title="No tasks match these filters" /> : (
                <ul className="divide-y divide-slate-100">
                  {employees.map(([id, c]) => (
                    <li key={id}>
                      <Link href={keep({ tab: 'employees', employee: id, assignee: null })} className="flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50">
                        <Avatar name={name(id)} src={people.get(id)?.avatar_url} size={30} className="ring-0" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-sm font-medium text-slate-900">{name(id)}</span>
                            <span className="shrink-0 text-xs text-slate-500 tabular-nums">
                              <b className="text-slate-900">{c.total}</b> · {c.completed} done{c.overdue ? <span className="text-red-600"> · {c.overdue} overdue</span> : null}
                            </span>
                          </div>
                          <Split c={c} className="mt-1.5" />
                        </div>
                        <ArrowRight className="h-4 w-4 shrink-0 text-slate-300" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardHeader title={<span className="inline-flex items-center gap-1.5"><Send className="h-4 w-4 text-slate-400" /> Assigned by — by assigner</span>}
                description="Tasks each person has given out" />
              {assigners.length === 0 ? <EmptyState icon={<Send className="h-5 w-5" />} title="No tasks match these filters" /> : (
                <ul className="divide-y divide-slate-100">
                  {assigners.map(([id, c]) => (
                    <li key={id}>
                      <Link href={id === 'unknown' ? '#' : `/tasks?by=${id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50">
                        <Avatar name={id === 'unknown' ? '?' : name(id)} src={people.get(id)?.avatar_url} size={30} className="ring-0" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-sm font-medium text-slate-900">{id === 'unknown' ? 'Not recorded' : name(id)}</span>
                            <span className="shrink-0 text-xs text-slate-500 tabular-nums">
                              <b className="text-slate-900">{c.total}</b> to {c.people.size} {c.people.size === 1 ? 'person' : 'people'} · {c.completed} done
                            </span>
                          </div>
                          <Split c={c} className="mt-1.5" />
                        </div>
                        <ArrowRight className="h-4 w-4 shrink-0 text-slate-300" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      ) : !selected ? (
        employees.length === 0 ? <Card><EmptyState icon={<Users className="h-5 w-5" />} title="No tasks match these filters" /></Card> : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {employees.map(([id, c]) => (
              <Link key={id} href={keep({ employee: id })} className="card block p-4 transition-shadow hover:shadow-md">
                <div className="flex items-center gap-3">
                  <Avatar name={name(id)} src={people.get(id)?.avatar_url} size={36} className="ring-0" />
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-900">{name(id)}</div>
                    <div className="truncate text-xs text-slate-500">{people.get(id)?.job_title ?? ' '}</div>
                  </div>
                  <div className="ml-auto text-right">
                    <div className="text-xl font-semibold text-slate-900 tabular-nums">{c.total}</div>
                    <div className="text-[11px] text-slate-500">tasks</div>
                  </div>
                </div>
                <Split c={c} className="mt-3" />
                <div className="mt-2 grid grid-cols-4 gap-1 text-center text-[11px] text-slate-500">
                  {GROUPS.map((g) => <div key={g}><div className="text-sm font-semibold text-slate-800 tabular-nums">{c[g]}</div>{STATUS_GROUPS[g].label}</div>)}
                </div>
                {c.overdue > 0 && <div className="mt-2 text-xs font-medium text-red-600">{c.overdue} overdue</div>}
              </Link>
            ))}
          </div>
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Link href={keep({ employee: null })} className="text-sm text-navy-700 hover:underline">← All employees</Link>
            <div className="flex items-center gap-2.5">
              <Avatar name={name(selected)} src={people.get(selected)?.avatar_url} size={36} className="ring-0" />
              <div>
                <div className="font-semibold text-slate-900">{name(selected)}</div>
                <div className="text-xs text-slate-500">{people.get(selected)?.job_title ?? 'Tasks assigned to this person'}</div>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            <StatTile label="Total tasks" value={selCounts!.total} href={statusHref(null)} />
            <StatTile label="Completed" value={selCounts!.completed} href={statusHref('done')} tone="success" />
            <StatTile label="In progress" value={selCounts!.progress} href={statusHref('progress')} tone="info" />
            <StatTile label="Under review" value={selCounts!.review} href={statusHref('review')} tone="warning" />
            <StatTile label="Pending" value={selCounts!.pending} href={statusHref('pending')} tone="info" />
            <StatTile label="Overdue" value={selCounts!.overdue} href={statusHref('overdue')} tone={selCounts!.overdue ? 'danger' : 'default'} />
          </div>
          <Card>
            <CardHeader title={`Tasks assigned to ${name(selected).split(' ')[0]}`} description="Each row shows who assigned it" />
            <TaskTable tasks={personTasks!.rows} emptyText="No tasks match these filters." />
            {personTasks!.count > personTasks!.rows.length && <p className="px-5 py-3 text-xs text-slate-500">Showing the latest {personTasks!.rows.length} of {personTasks!.count}. Narrow with the filters above.</p>}
          </Card>
        </>
      )}
    </div>
  );
}
