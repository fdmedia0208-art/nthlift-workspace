import { FileDown, FileSpreadsheet, FileText } from 'lucide-react';
import { requirePermission } from '@/lib/session';
import { getReport, reportRange, type ReportKind } from '@/lib/reports';
import { fmt } from '@/lib/dates';
import { Card, CardHeader, EmptyState, PageHeader } from '@/components/ui/primitives';
import { StatTile } from '@/components/dashboard-bits';
import { HBarChart, TimeBarChart } from '@/components/charts';
import { SegmentedLinks } from '@/components/tasks/task-views';
import { ReportDatePicker } from './report-date';

export const metadata = { title: 'Reports' };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePermission('reports.view');
  const sp = await searchParams;
  const kind = (['daily', 'weekly', 'monthly'].includes(sp.kind ?? '') ? sp.kind : 'weekly') as ReportKind;
  const range = reportRange(kind, sp.date ?? '', session.tz);
  const r = await getReport(kind, range.anchor, session.tz);
  const exportHref = (format: string) => `/api/reports/export?kind=${kind}&date=${range.anchor}&format=${format}`;
  const onTimePct = r.completed ? Math.round((r.on_time_completed / r.completed) * 100) : null;
  const overduePct = r.due_in_period ? Math.round((r.overdue_in_period / r.due_in_period) * 100) : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports"
        description={r.label}
        actions={
          <div className="flex flex-wrap gap-2">
            <a href={exportHref('pdf')} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium hover:bg-slate-50"><FileText className="h-4 w-4 text-red-600" /> PDF</a>
            <a href={exportHref('xlsx')} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium hover:bg-slate-50"><FileSpreadsheet className="h-4 w-4 text-emerald-700" /> Excel</a>
            <a href={exportHref('csv')} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium hover:bg-slate-50"><FileDown className="h-4 w-4 text-slate-600" /> CSV</a>
          </div>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedLinks param="kind" value={kind === 'weekly' ? '' : kind} items={[{ value: 'daily', label: 'Daily' }, { value: '', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }]} />
        <ReportDatePicker value={range.anchor} />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label={kind === 'daily' ? 'Assigned today' : 'Total assigned'} value={r.assigned} />
        <StatTile label={kind === 'daily' ? 'Completed today' : 'Total completed'} value={r.completed} tone="success" />
        <StatTile label="Pending (now)" value={r.pending} />
        <StatTile label="Overdue (now)" value={r.overdue} tone={r.overdue ? 'danger' : 'default'} />
        <StatTile label="Pending review" value={r.pending_review} tone="warning" />
        <StatTile label="Revision requests" value={r.revisions} />
        <StatTile label="On-time completion" value={onTimePct === null ? '—' : `${onTimePct}%`} sub={`${r.on_time_completed} of ${r.completed} on time`} />
        <StatTile label="Overdue rate" value={overduePct === null ? '—' : `${overduePct}%`} sub={`${r.overdue_in_period} of ${r.due_in_period} due in period missed deadline`} />
      </div>

      {kind !== 'daily' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card><CardHeader title="Creative output per day" description={`Weighted output: ${r.weighted_output} points`} /><div className="p-3"><TimeBarChart data={r.by_day.map((d) => ({ name: d.day.slice(5), value: Number(d.completed) }))} /></div></Card>
          <Card><CardHeader title="Category-wise output" description="Completed in period" /><div className="p-3"><HBarChart data={r.by_category.filter((c) => c.completed > 0).map((c) => ({ name: c.name, value: Number(c.completed) }))} /></div></Card>
          <Card><CardHeader title="Client-wise production" description="Completed in period" /><div className="p-3"><HBarChart data={r.by_client.filter((c) => c.completed > 0).slice(0, 12).map((c) => ({ name: c.name, value: Number(c.completed) }))} /></div></Card>
          <Card><CardHeader title="Employee productivity" description="Completed (tasks due in period)" /><div className="p-3"><HBarChart data={r.performance.map((p) => ({ name: p.full_name, value: p.completed })).sort((a, b) => b.value - a.value).slice(0, 12)} /></div></Card>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <ListCard title={kind === 'daily' ? 'Tasks assigned today' : 'Tasks assigned'} rows={r.assigned_list.map((t) => [`#${t.task_number} ${t.title}`, t.client ?? '—', fmt(t.deadline, session.tz, 'dd MMM HH:mm')])} head={['Task', 'Client', 'Deadline']} />
        <ListCard title={kind === 'daily' ? 'Tasks completed today' : 'Tasks completed'} rows={r.completed_list.map((t) => [`#${t.task_number} ${t.title}`, t.client ?? '—', t.on_time ? 'On time' : 'Late'])} head={['Task', 'Client', 'Deadline']} />
      </div>
      <ListCard title="Overdue tasks (now)" rows={r.overdue_list.map((t) => [`#${t.task_number} ${t.title}`, t.client ?? '—', fmt(t.deadline, session.tz, 'dd MMM HH:mm')])} head={['Task', 'Client', 'Was due']} />

      {kind !== 'daily' && (
        <Card>
          <CardHeader title="Employee performance" />
          {r.performance.length === 0 ? <EmptyState title="No assigned work in this period" /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-border text-left text-xs text-slate-500">{['Employee', 'Assigned', 'Completed', 'Pending', 'Overdue', 'Revisions', 'On-time', 'Weighted output'].map((h) => <th key={h} className="px-3 py-2 font-medium first:pl-5">{h}</th>)}</tr></thead>
                <tbody>{r.performance.map((p) => (
                  <tr key={p.profile_id} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 pr-3 pl-5 font-medium">{p.full_name}</td><td className="px-3 tabular-nums">{p.total_assigned}</td><td className="px-3 tabular-nums">{p.completed}</td>
                    <td className="px-3 tabular-nums">{p.pending}</td><td className="px-3 tabular-nums">{p.overdue}</td><td className="px-3 tabular-nums">{p.revision_rounds}</td>
                    <td className="px-3 tabular-nums">{p.on_time_pct === null ? '—' : `${p.on_time_pct}%`}</td><td className="px-3 tabular-nums">{p.weighted_output}</td>
                  </tr>))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function ListCard({ title, rows, head }: { title: string; rows: string[][]; head: string[] }) {
  return (
    <Card>
      <CardHeader title={title} description={`${rows.length} task${rows.length === 1 ? '' : 's'}`} />
      {rows.length === 0 ? <p className="px-5 py-6 text-center text-sm text-slate-500">None.</p> : (
        <div className="max-h-80 overflow-y-auto scroll-thin">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white"><tr className="border-b border-border text-left text-xs text-slate-500">{head.map((h) => <th key={h} className="px-3 py-2 font-medium first:pl-5">{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-slate-100 last:border-0">{r.map((c, j) => <td key={j} className={`px-3 py-2 first:pl-5 ${j === 0 ? 'font-medium text-slate-800' : 'text-slate-600'}`}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
