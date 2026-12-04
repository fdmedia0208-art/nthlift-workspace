'use client';
import * as React from 'react';
import Link from 'next/link';
import { addDays, addMonths, addWeeks, format, isSameMonth, startOfMonth, startOfWeek, endOfMonth, endOfWeek, isToday } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, Checkbox } from '@/components/ui/primitives';
import { SegmentedLinks, useQueryUpdater } from '@/components/tasks/task-views';
import { PriorityBadge, StatusBadge } from '@/components/task-badges';
import { deadlineState, type DeadlineState } from '@/lib/dates';
import type { TaskPriority, TaskStatus } from '@/lib/types';
import { cn } from '@/lib/utils';

export interface CalTask {
  id: string; task_number: number; title: string; status: TaskStatus; priority: TaskPriority; deadline: string;
  client: { name: string } | null; category: { color: string; icon: string; name: string } | null;
  assignees: { is_primary: boolean; profile: { full_name: string } | null }[];
}

const STATE_CLS: Record<DeadlineState, string> = {
  overdue: 'border-l-red-500 bg-red-50 text-red-900',
  today: 'border-l-amber-500 bg-amber-50 text-amber-900',
  tomorrow: 'border-l-sky-500 bg-sky-50 text-sky-900',
  upcoming: 'border-l-navy-500 bg-navy-50 text-navy-900',
  done: 'border-l-green-600 bg-green-50 text-green-900 line-through decoration-green-700/40',
  none: 'border-l-slate-300 bg-slate-50 text-slate-700',
};
const LEGEND: { s: DeadlineState; label: string }[] = [
  { s: 'overdue', label: 'Overdue' }, { s: 'today', label: 'Due today' }, { s: 'tomorrow', label: 'Due tomorrow' }, { s: 'upcoming', label: 'Upcoming' }, { s: 'done', label: 'Completed' },
];

export function CalendarView({ tasks, view, anchor, tz, mine, canToggleMine }: { tasks: CalTask[]; view: 'day' | 'week' | 'month'; anchor: string; tz: string; mine: boolean; canToggleMine: boolean }) {
  const update = useQueryUpdater();
  const a = new Date(`${anchor}T00:00`);
  const byDay = React.useMemo(() => {
    const m = new Map<string, CalTask[]>();
    for (const t of tasks) { const k = formatInTimeZone(t.deadline, tz, 'yyyy-MM-dd'); m.set(k, [...(m.get(k) ?? []), t]); }
    return m;
  }, [tasks, tz]);
  const shift = (dir: 1 | -1) => {
    const d = view === 'month' ? addMonths(a, dir) : view === 'week' ? addWeeks(a, dir) : addDays(a, dir);
    update({ date: format(d, 'yyyy-MM-dd') });
  };
  const title = view === 'month' ? format(a, 'MMMM yyyy') : view === 'week'
    ? `${format(startOfWeek(a, { weekStartsOn: 1 }), 'dd MMM')} – ${format(endOfWeek(a, { weekStartsOn: 1 }), 'dd MMM yyyy')}` : format(a, 'EEEE, dd MMMM yyyy');

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" onClick={() => shift(-1)} aria-label="Previous"><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="outline" size="sm" onClick={() => update({ date: null })}>Today</Button>
          <Button variant="outline" size="icon" onClick={() => shift(1)} aria-label="Next"><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {canToggleMine && <Checkbox label="Only my tasks" checked={mine} onChange={(e) => update({ mine: e.target.checked ? '1' : null })} />}
          <SegmentedLinks param="view" value={view === 'month' ? '' : view} items={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: '', label: 'Month' }]} />
        </div>
      </div>
      <div className="flex flex-wrap gap-3 border-b border-border px-4 py-2 text-xs text-slate-600">
        {LEGEND.map((l) => <span key={l.s} className={cn('rounded border-l-4 px-2 py-0.5', STATE_CLS[l.s])}>{l.label}</span>)}
      </div>

      {view === 'month' && (
        <div className="overflow-x-auto">
          <div className="grid min-w-[760px] grid-cols-7">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="border-b border-border bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-500">{d}</div>)}
            {(() => {
              const days: Date[] = [];
              for (let d = startOfWeek(startOfMonth(a), { weekStartsOn: 1 }); d <= endOfWeek(endOfMonth(a), { weekStartsOn: 1 }); d = addDays(d, 1)) days.push(d);
              return days.map((d) => {
                const key = format(d, 'yyyy-MM-dd');
                const items = byDay.get(key) ?? [];
                return (
                  <div key={key} className={cn('min-h-28 border-r border-b border-slate-100 p-1.5', !isSameMonth(d, a) && 'bg-slate-50/60')}>
                    <button onClick={() => update({ view: 'day', date: key })} className={cn('mb-1 flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium', isToday(d) ? 'bg-navy-900 text-white' : isSameMonth(d, a) ? 'text-slate-700 hover:bg-slate-100' : 'text-slate-400')}>{format(d, 'd')}</button>
                    <div className="space-y-1">
                      {items.slice(0, 3).map((t) => <Chip key={t.id} t={t} tz={tz} />)}
                      {items.length > 3 && <button onClick={() => update({ view: 'day', date: key })} className="px-1 text-[11px] font-medium text-navy-700 hover:underline">+{items.length - 3} more</button>}
                    </div>
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}

      {view === 'week' && (
        <div className="grid grid-cols-1 divide-y divide-slate-100 md:grid-cols-7 md:divide-x md:divide-y-0">
          {Array.from({ length: 7 }).map((_, i) => {
            const d = addDays(startOfWeek(a, { weekStartsOn: 1 }), i);
            const items = byDay.get(format(d, 'yyyy-MM-dd')) ?? [];
            return (
              <div key={i} className="min-h-40 p-2">
                <div className={cn('mb-2 text-xs font-semibold', isToday(d) ? 'text-navy-800' : 'text-slate-500')}>{format(d, 'EEE dd')}</div>
                <div className="space-y-1.5">{items.map((t) => <Chip key={t.id} t={t} tz={tz} showTime />)}</div>
              </div>
            );
          })}
        </div>
      )}

      {view === 'day' && (
        <div className="divide-y divide-slate-100">
          {(byDay.get(anchor) ?? []).length === 0 && <p className="px-4 py-10 text-center text-sm text-slate-500">No deadlines on this day.</p>}
          {(byDay.get(anchor) ?? []).map((t) => {
            const st = deadlineState(t.deadline, t.status, tz);
            return (
              <Link key={t.id} href={`/tasks/${t.id}`} className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-slate-50">
                <span className={cn('w-14 rounded border-l-4 px-1.5 py-0.5 text-center text-xs font-semibold', STATE_CLS[st])}>{formatInTimeZone(t.deadline, tz, 'HH:mm')}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-slate-900">{t.title}</div>
                  <div className="text-xs text-slate-500">#{t.task_number} · {t.client?.name ?? 'No client'} · {t.category?.name} · {t.assignees.find((x) => x.is_primary)?.profile?.full_name}</div>
                </div>
                <PriorityBadge priority={t.priority} />
                <StatusBadge status={t.status} />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Chip({ t, tz, showTime }: { t: CalTask; tz: string; showTime?: boolean }) {
  const st = deadlineState(t.deadline, t.status, tz);
  return (
    <Link href={`/tasks/${t.id}`} title={`${t.title} — ${t.client?.name ?? ''}`}
      className={cn('block truncate rounded border-l-4 px-1.5 py-0.5 text-[11px] font-medium hover:brightness-95', STATE_CLS[st], t.priority === 'urgent' && 'ring-1 ring-red-300')}>
      {showTime && <span className="mr-1 opacity-70">{formatInTimeZone(t.deadline, tz, 'HH:mm')}</span>}{t.title}
    </Link>
  );
}
