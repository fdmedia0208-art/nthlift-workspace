import { formatInTimeZone, fromZonedTime, toZonedTime } from 'date-fns-tz';
import { addDays, differenceInCalendarDays, endOfMonth, startOfDay, startOfMonth, startOfWeek } from 'date-fns';
import type { TaskStatus } from './types';

export const DEFAULT_TZ = 'Asia/Dubai';

export function fmt(date: string | Date | null | undefined, tz: string, pattern = 'dd MMM yyyy, HH:mm') {
  if (!date) return '—';
  try { return formatInTimeZone(date, tz, pattern); } catch { return '—'; }
}

export function fmtShort(date: string | Date | null | undefined, tz: string) {
  if (!date) return '—';
  const d = new Date(date);
  const days = dayDiff(d, tz);
  const time = fmt(d, tz, 'HH:mm');
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Tomorrow ${time}`;
  if (days === -1) return `Yesterday ${time}`;
  if (Math.abs(days) < 7) return fmt(d, tz, 'EEE HH:mm');
  return fmt(d, tz, 'dd MMM, HH:mm');
}

export function timeAgo(date: string | Date) {
  const s = Math.round((Date.now() - new Date(date).getTime()) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(date).toLocaleDateString();
}

/** Calendar-day difference between a date and "today", both in the company timezone. */
export function dayDiff(date: Date, tz: string) {
  return differenceInCalendarDays(toZonedTime(date, tz), toZonedTime(new Date(), tz));
}

/** "2026-12-05T18:00" (wall time in tz) -> ISO UTC */
export function zonedInputToIso(value: string, tz: string): string | null {
  if (!value) return null;
  try { return fromZonedTime(value, tz).toISOString(); } catch { return null; }
}

/** ISO -> "yyyy-MM-ddTHH:mm" wall time in tz (for datetime-local inputs) */
export function isoToZonedInput(iso: string | null | undefined, tz: string): string {
  if (!iso) return '';
  return formatInTimeZone(iso, tz, "yyyy-MM-dd'T'HH:mm");
}

/** Wall time "now" in tz as datetime-local string, optionally shifted. */
export function deadlinePreset(preset: 'today' | 'tomorrow' | '3days' | 'nextweek', tz: string, hour = 18): string {
  const now = toZonedTime(new Date(), tz);
  let d = startOfDay(now);
  if (preset === 'tomorrow') d = addDays(d, 1);
  if (preset === '3days') d = addDays(d, 3);
  if (preset === 'nextweek') d = addDays(startOfWeek(addDays(now, 7), { weekStartsOn: 1 }), 0);
  if (preset === 'today' && now.getHours() >= hour) {
    // past 6pm already: end of day
    return formatLocal(d, 23, 59);
  }
  return formatLocal(d, hour, 0);
}

function formatLocal(d: Date, h: number, m: number) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(h)}:${pad(m)}`;
}

export type Period = 'today' | 'week' | 'month' | 'all' | 'custom';

/** UTC bounds [from, to) for a period expressed in the company timezone. */
export function periodRange(period: Period, tz: string, custom?: { from?: string; to?: string }) {
  const now = toZonedTime(new Date(), tz);
  let from: Date | null = null;
  let to: Date | null = null;
  if (period === 'today') { from = startOfDay(now); to = addDays(from, 1); }
  if (period === 'week') { from = startOfWeek(now, { weekStartsOn: 1 }); to = addDays(from, 7); }
  if (period === 'month') { from = startOfMonth(now); to = addDays(endOfMonth(now), 1); to = startOfDay(to); }
  if (period === 'custom') {
    from = custom?.from ? startOfDay(new Date(`${custom.from}T00:00`)) : null;
    to = custom?.to ? addDays(startOfDay(new Date(`${custom.to}T00:00`)), 1) : null;
  }
  const toUtc = (d: Date | null) => (d ? fromZonedTime(formatLocal(d, d.getHours(), d.getMinutes()), tz).toISOString() : null);
  return { from: toUtc(from), to: toUtc(to) };
}

export type DeadlineState = 'overdue' | 'today' | 'tomorrow' | 'upcoming' | 'done' | 'none';

export function deadlineState(deadline: string | null, status: TaskStatus, tz: string): DeadlineState {
  if (status === 'approved' || status === 'completed') return 'done';
  if (!deadline) return 'none';
  const d = new Date(deadline);
  if (d.getTime() < Date.now()) return 'overdue';
  const diff = dayDiff(d, tz);
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  return 'upcoming';
}

export const DEADLINE_STYLE: Record<DeadlineState, string> = {
  overdue: 'text-red-700 bg-red-50 ring-red-200',
  today: 'text-amber-800 bg-amber-50 ring-amber-200',
  tomorrow: 'text-sky-800 bg-sky-50 ring-sky-200',
  upcoming: 'text-slate-700 bg-white ring-slate-200',
  done: 'text-green-800 bg-green-50 ring-green-200',
  none: 'text-slate-500 bg-white ring-slate-200',
};

export function todayInTz(tz: string) {
  return formatInTimeZone(new Date(), tz, 'yyyy-MM-dd');
}
