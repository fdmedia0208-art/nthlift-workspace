import Link from 'next/link';
import { formatInTimeZone } from 'date-fns-tz';
import { Users } from 'lucide-react';
import { requirePermission } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getLookups, getPerformance } from '@/lib/data';
import { periodRange, type Period } from '@/lib/dates';
import { ROLE_LABELS } from '@/lib/constants';
import { Avatar, Card, CardHeader, EmptyState, PageHeader } from '@/components/ui/primitives';
import { PeriodFilter, WorkloadBar } from '@/components/dashboard-bits';
import { HBarChart, TimeBarChart } from '@/components/charts';
import { TeamFilters } from './team-filters';

export const metadata = { title: 'Team' };

export default async function TeamPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePermission('team.view_workload');
  const sp = await searchParams;
  const period = (sp.period as Period) || 'month';
  const range = periodRange(period, session.tz, { from: sp.from, to: sp.to });
  const [perf, lookups] = await Promise.all([
    getPerformance({ from: range.from, to: range.to, category: sp.category, client: sp.client, profile: sp.employee }),
    getLookups(session.userId),
  ]);

  // completions over time (real approval timestamps)
  const supabase = await createClient();
  const chartFrom = range.from ?? new Date(Date.now() - 90 * 86400e3).toISOString();
  let q = supabase.from('tasks').select(`approved_at${sp.employee ? ', a:task_assignees!inner(profile_id)' : ''}`)
    .not('approved_at', 'is', null).gte('approved_at', chartFrom).order('approved_at').limit(5000);
  if (range.to) q = q.lt('approved_at', range.to);
  if (sp.employee) q = q.eq('a.profile_id', sp.employee);
  if (sp.category) q = q.eq('category_id', sp.category);
  if (sp.client) q = q.eq('client_id', sp.client);
  const { data: done } = await q;
  const weekly = period === 'month' || period === 'all' || period === 'custom';
  const bucket = new Map<string, number>();
  for (const r of (done ?? []) as unknown as { approved_at: string }[]) {
    const d = new Date(r.approved_at);
    const k = weekly ? `Wk of ${formatInTimeZone(new Date(d.getTime() - ((Number(formatInTimeZone(d, session.tz, 'i')) - 1) * 86400e3)), session.tz, 'dd MMM')}` : formatInTimeZone(d, session.tz, 'EEE dd');
    bucket.set(k, (bucket.get(k) ?? 0) + 1);
  }
  const series = [...bucket.entries()].map(([name, value]) => ({ name, value }));
  const active = perf.filter((p) => p.total_assigned > 0 || p.open_hours > 0 || sp.employee);

  return (
    <div className="space-y-5">
      <PageHeader title="Team performance & workload" description="Measured from actual task records and deadlines — not invented scores. Effort is weighted by category complexity." actions={<PeriodFilter value={period} />} />
      <TeamFilters people={lookups.people} categories={lookups.categories} clients={lookups.clients} />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title={weekly ? 'Completed per week' : 'Completed per day'} description="Approved / completed tasks" />
          <div className="p-3"><TimeBarChart data={series} /></div>
        </Card>
        <Card>
          <CardHeader title="Weighted output" description="Completed tasks × category complexity weight" />
          <div className="p-3"><HBarChart unit="weighted points" data={active.filter((p) => p.weighted_output > 0).map((p) => ({ name: p.full_name, value: Number(p.weighted_output) })).sort((a, b) => b.value - a.value).slice(0, 10)} /></div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Per employee" description="Period = tasks due in the selected range. Workload = estimated hours of all open tasks vs weekly capacity." />
        {active.length === 0 ? <EmptyState icon={<Users className="h-5 w-5" />} title="No assigned work in this period" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-slate-500">
                  {['Employee', 'Assigned', 'Completed', 'Pending', 'Overdue', 'In revision', 'Revision rounds', 'Avg. completion', 'On-time', 'Workload'].map((h) => <th key={h} className="px-3 py-2.5 font-medium first:pl-5">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {active.map((p) => (
                  <tr key={p.profile_id} className="border-b border-slate-100 last:border-0">
                    <td className="py-2.5 pr-3 pl-5">
                      <Link href={`/tasks?assignee=${p.profile_id}`} className="flex items-center gap-2.5">
                        <Avatar name={p.full_name} src={p.avatar_url} size={28} className="ring-0" />
                        <span><span className="block font-medium text-slate-900">{p.full_name}</span><span className="text-xs text-slate-500">{p.job_title ?? ROLE_LABELS[p.role_id] ?? p.role_id}</span></span>
                      </Link>
                    </td>
                    <td className="px-3 tabular-nums">{p.total_assigned}</td>
                    <td className="px-3 tabular-nums">{p.completed}</td>
                    <td className="px-3 tabular-nums">{p.pending}</td>
                    <td className={`px-3 tabular-nums ${p.overdue ? 'font-semibold text-red-600' : ''}`}>{p.overdue}</td>
                    <td className="px-3 tabular-nums">{p.in_revision}</td>
                    <td className="px-3 tabular-nums">{p.revision_rounds}</td>
                    <td className="px-3 tabular-nums">{p.avg_completion_hours === null ? '—' : p.avg_completion_hours >= 48 ? `${(p.avg_completion_hours / 24).toFixed(1)} d` : `${p.avg_completion_hours} h`}</td>
                    <td className="px-3 tabular-nums">{p.on_time_pct === null ? '—' : `${p.on_time_pct}%`}</td>
                    <td className="w-44 px-3"><WorkloadBar pct={p.capacity_hours ? Math.round((p.open_hours / p.capacity_hours) * 100) : 0} hours={p.open_hours} capacity={p.capacity_hours} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
