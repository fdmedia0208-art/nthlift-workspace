'use client';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const NAVY = '#172E60';
const GRID = 'rgba(100,116,139,0.18)';
const AXIS = '#64748B';

function ChartTooltip({ active, payload, label, unit }: { active?: boolean; payload?: { value: number }[]; label?: string; unit?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
      <div className="font-medium text-slate-900">{label}</div>
      <div className="mt-0.5 text-slate-600"><span className="font-semibold text-slate-900">{payload[0].value}</span> {unit}</div>
    </div>
  );
}

/** Horizontal single-series bars: one measure per category (status, client, category, person). */
export function HBarChart({ data, unit = 'tasks', height }: { data: { name: string; value: number }[]; unit?: string; height?: number }) {
  const h = height ?? Math.max(160, data.length * 34 + 24);
  if (!data.length) return <div className="flex h-40 items-center justify-center text-sm text-slate-500">No data for this period.</div>;
  return (
    <div style={{ height: h }} className="text-slate-700" role="img" aria-label={`Bar chart: ${data.map((d) => `${d.name} ${d.value}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 28, bottom: 4, left: 4 }} barCategoryGap={8}>
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" allowDecimals={false} tick={{ fill: AXIS, fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="name" width={128} tick={{ fill: 'currentColor', fontSize: 12 }} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: 'rgba(100,116,139,0.12)' }} content={<ChartTooltip unit={unit} />} />
          <Bar dataKey="value" fill={NAVY} radius={[0, 4, 4, 0]} maxBarSize={18}
            label={{ position: 'right', fill: 'currentColor', fontSize: 11 }} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Vertical single-series bars over time (e.g. completions per day). */
export function TimeBarChart({ data, unit = 'completed', height = 220 }: { data: { name: string; value: number }[]; unit?: string; height?: number }) {
  if (!data.length) return <div className="flex h-40 items-center justify-center text-sm text-slate-500">No data for this period.</div>;
  return (
    <div style={{ height }} className="text-slate-600" role="img" aria-label={`Bar chart over time: ${data.map((d) => `${d.name} ${d.value}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="name" tick={{ fill: AXIS, fontSize: 11 }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <YAxis allowDecimals={false} tick={{ fill: AXIS, fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: 'rgba(100,116,139,0.12)' }} content={<ChartTooltip unit={unit} />} />
          <Bar dataKey="value" fill={NAVY} radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
