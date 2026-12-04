import 'server-only';
import { addDays, addMonths, startOfMonth, startOfWeek } from 'date-fns';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { createClient } from './supabase/server';
import { getPerformance } from './data';
import type { PerformanceRow } from './types';

export type ReportKind = 'daily' | 'weekly' | 'monthly';

export interface ReportData {
  kind: ReportKind;
  label: string;
  from: string;
  to: string;
  assigned: number;
  completed: number;
  pending: number;
  pending_review: number;
  overdue: number;
  revisions: number;
  due_in_period: number;
  overdue_in_period: number;
  on_time_completed: number;
  weighted_output: number;
  by_category: { name: string; completed: number; assigned: number }[];
  by_client: { name: string; completed: number; assigned: number; open: number }[];
  by_day: { day: string; completed: number }[];
  assigned_list: { task_number: number; title: string; client: string | null; category: string; status: string; deadline: string | null }[];
  completed_list: { task_number: number; title: string; client: string | null; category: string; done_at: string; deadline: string | null; on_time: boolean }[];
  overdue_list: { task_number: number; title: string; client: string | null; category: string; status: string; deadline: string }[];
  performance: PerformanceRow[];
}

export function reportRange(kind: ReportKind, date: string, tz: string) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00`) : new Date(`${formatInTimeZone(new Date(), tz, 'yyyy-MM-dd')}T00:00`);
  const start = kind === 'daily' ? d : kind === 'weekly' ? startOfWeek(d, { weekStartsOn: 1 }) : startOfMonth(d);
  const end = kind === 'daily' ? addDays(start, 1) : kind === 'weekly' ? addDays(start, 7) : addMonths(start, 1);
  const local = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}T00:00`;
  const fmtD = (x: Date) => x.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const label = kind === 'daily' ? `Daily report · ${fmtD(start)}`
    : kind === 'weekly' ? `Weekly report · ${fmtD(start)} – ${fmtD(addDays(end, -1))}`
    : `Monthly report · ${start.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}`;
  return { from: fromZonedTime(local(start), tz).toISOString(), to: fromZonedTime(local(end), tz).toISOString(), label, anchor: local(start).slice(0, 10) };
}

export async function getReport(kind: ReportKind, date: string, tz: string): Promise<ReportData> {
  const r = reportRange(kind, date, tz);
  const supabase = await createClient();
  const [{ data, error }, performance] = await Promise.all([
    supabase.rpc('report_data', { p_from: r.from, p_to: r.to }),
    getPerformance({ from: r.from, to: r.to }),
  ]);
  if (error) throw new Error(error.message);
  const d = data as Omit<ReportData, 'kind' | 'label' | 'performance'>;
  return { ...d, kind, label: r.label, from: r.from, to: r.to, performance: performance.filter((p) => p.total_assigned > 0) };
}
