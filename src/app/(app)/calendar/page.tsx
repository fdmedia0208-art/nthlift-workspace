import { addDays, endOfMonth, endOfWeek, startOfMonth, startOfWeek } from 'date-fns';
import { fromZonedTime, formatInTimeZone } from 'date-fns-tz';
import { requireSession, can } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { PERSON } from '@/lib/data';
import { PageHeader } from '@/components/ui/primitives';
import { CalendarView, type CalTask } from './calendar-view';

export const metadata = { title: 'Calendar' };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requireSession();
  const sp = await searchParams;
  const view = (['day', 'week', 'month'].includes(sp.view ?? '') ? sp.view : 'month') as 'day' | 'week' | 'month';
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? '') ? sp.date! : formatInTimeZone(new Date(), session.tz, 'yyyy-MM-dd');
  const mine = sp.mine === '1' || !(can(session, 'tasks.view_all') || can(session, 'tasks.view_team'));

  const a = new Date(`${anchor}T00:00`);
  const start = view === 'month' ? startOfWeek(startOfMonth(a), { weekStartsOn: 1 }) : view === 'week' ? startOfWeek(a, { weekStartsOn: 1 }) : a;
  const end = view === 'month' ? addDays(endOfWeek(endOfMonth(a), { weekStartsOn: 1 }), 1) : view === 'week' ? addDays(startOfWeek(a, { weekStartsOn: 1 }), 7) : addDays(a, 1);
  const iso = (d: Date) => fromZonedTime(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T00:00`, session.tz).toISOString();

  const supabase = await createClient();
  const select = `id, task_number, title, status, priority, deadline, client:clients(name), category:task_categories(color, icon, name),
    assignees:task_assignees(is_primary, profile:profiles!task_assignees_profile_id_fkey(${PERSON}))${mine ? ', me:task_assignees!inner(profile_id)' : ''}`;
  let q = supabase.from('tasks').select(select).neq('status', 'draft').gte('deadline', iso(start)).lt('deadline', iso(end)).order('deadline').limit(1000);
  if (mine) q = q.eq('me.profile_id', session.userId);
  const { data } = await q;

  return (
    <div>
      <PageHeader title="Calendar" description={`Deadlines in ${session.tz}`} />
      <CalendarView tasks={(data ?? []) as unknown as CalTask[]} view={view} anchor={anchor} tz={session.tz} mine={mine} canToggleMine={can(session, 'tasks.view_all') || can(session, 'tasks.view_team')} />
    </div>
  );
}
