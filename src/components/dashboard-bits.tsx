'use client';
import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Button, Input, Progress } from '@/components/ui/primitives';
import { SegmentedLinks, useQueryUpdater } from '@/components/tasks/task-views';
import { cn } from '@/lib/utils';

export function StatTile({ label, value, href, tone = 'default', icon, sub }: {
  label: string; value: number | string; href?: string; tone?: 'default' | 'danger' | 'warning' | 'success' | 'info'; icon?: React.ReactNode; sub?: string;
}) {
  const toneCls = {
    default: 'text-slate-900', danger: 'text-red-600', warning: 'text-amber-600', success: 'text-emerald-700', info: 'text-navy-800',
  }[tone];
  const inner = (
    <div className={cn('card h-full px-4 py-3.5 transition-shadow', href && 'hover:shadow-md')}>
      <div className="flex items-center justify-between text-[13px] font-medium text-slate-500">
        <span>{label}</span>
        {icon && <span className="text-slate-400">{icon}</span>}
      </div>
      <div className={cn('mt-1.5 text-2xl font-semibold tabular-nums tracking-tight', toneCls)}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

export function PeriodFilter({ value }: { value: string }) {
  const params = useSearchParams();
  const update = useQueryUpdater();
  const [from, setFrom] = React.useState(params.get('from') ?? '');
  const [to, setTo] = React.useState(params.get('to') ?? '');
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SegmentedLinks
        param="period"
        value={value}
        items={[
          { value: 'today', label: 'Today' },
          { value: 'week', label: 'This week' },
          { value: 'month', label: 'This month' },
          { value: 'all', label: 'All time' },
          { value: 'custom', label: 'Custom' },
        ]}
      />
      {value === 'custom' && (
        <div className="flex items-center gap-1.5">
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-auto" aria-label="From date" />
          <span className="text-slate-400">–</span>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-auto" aria-label="To date" />
          <Button size="sm" variant="outline" onClick={() => update({ period: 'custom', from, to })}>Apply</Button>
        </div>
      )}
    </div>
  );
}

export function WorkloadBar({ pct, hours, capacity }: { pct: number; hours: number; capacity: number }) {
  const bar = pct > 100 ? 'bg-red-500' : pct > 80 ? 'bg-amber-500' : 'bg-navy-700';
  return (
    <div title={`${hours}h of open work vs ${capacity}h weekly capacity`}>
      <div className="mb-1 flex justify-between text-xs text-slate-500"><span>{hours}h open</span><span className="tabular-nums">{pct}%</span></div>
      <Progress value={pct} barClassName={bar} />
    </div>
  );
}

