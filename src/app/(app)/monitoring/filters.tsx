'use client';
import { useSearchParams } from 'next/navigation';
import { Button, Select } from '@/components/ui/primitives';
import { PeriodFilter } from '@/components/dashboard-bits';
import { useQueryUpdater } from '@/components/tasks/task-views';
import { PRIORITIES, PRIORITY_META } from '@/lib/constants';

/** Assigned by · Assigned to · Status · Priority · assignment date range */
export function MonitoringFilters({ people, showAssignee = true }: { people: { id: string; full_name: string }[]; showAssignee?: boolean }) {
  const params = useSearchParams();
  const update = useQueryUpdater();
  const active = ['by', 'assignee', 'status', 'priority', 'period', 'from', 'to'].some((k) => params.get(k));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={params.get('by') ?? ''} onChange={(e) => update({ by: e.target.value })} className="w-auto max-w-52" aria-label="Assigned by">
          <option value="">Assigned by: anyone</option>
          {people.map((p) => <option key={p.id} value={p.id}>By {p.full_name}</option>)}
        </Select>
        {showAssignee && (
          <Select value={params.get('assignee') ?? ''} onChange={(e) => update({ assignee: e.target.value })} className="w-auto max-w-52" aria-label="Assigned to">
            <option value="">Assigned to: anyone</option>
            {people.map((p) => <option key={p.id} value={p.id}>To {p.full_name}</option>)}
          </Select>
        )}
        <Select value={params.get('status') ?? ''} onChange={(e) => update({ status: e.target.value })} className="w-auto" aria-label="Status">
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="progress">In progress</option>
          <option value="review">Under review</option>
          <option value="done">Completed</option>
          <option value="overdue">Overdue</option>
        </Select>
        <Select value={params.get('priority') ?? ''} onChange={(e) => update({ priority: e.target.value })} className="w-auto" aria-label="Priority">
          <option value="">Any priority</option>
          {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_META[p].label}</option>)}
        </Select>
        {active && (
          <Button variant="ghost" size="sm" onClick={() => update({ by: null, assignee: null, status: null, priority: null, period: null, from: null, to: null })}>Clear</Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span>Assigned:</span>
        <PeriodFilter value={params.get('period') ?? 'all'} />
      </div>
    </div>
  );
}
