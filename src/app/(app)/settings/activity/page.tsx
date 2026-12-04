import Link from 'next/link';
import { requirePermission } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { PERSON } from '@/lib/data';
import { fmt } from '@/lib/dates';
import { ACTIVITY_LABELS, STATUS_META } from '@/lib/constants';
import { Avatar, Card, CardHeader } from '@/components/ui/primitives';
import type { TaskStatus } from '@/lib/types';

export const metadata = { title: 'Activity log' };

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePermission('activity.view');
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1));
  const size = 50;
  const supabase = await createClient();
  let q = supabase.from('activity_logs')
    .select(`id, action, from_status, to_status, details, created_at, actor:profiles!activity_logs_actor_id_fkey(${PERSON}), task:tasks(id, task_number, title), client:clients(id, name)`, { count: 'exact' })
    .order('created_at', { ascending: false }).range((page - 1) * size, page * size - 1);
  if (sp.action) q = q.eq('action', sp.action);
  const { data, count } = await q;
  type Row = { id: number; action: string; from_status: TaskStatus | null; to_status: TaskStatus | null; created_at: string; details: Record<string, unknown>; actor: { full_name: string; avatar_url: string | null } | null; task: { id: string; task_number: number; title: string } | null; client: { id: string; name: string } | null };
  const rows = (data ?? []) as unknown as Row[];
  return (
    <Card>
      <CardHeader title="Audit log" description={`${count ?? 0} events · every status change is recorded with user, date and time`} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead><tr className="border-b border-border text-left text-xs text-slate-500"><th className="px-5 py-2 font-medium">When ({session.tz})</th><th className="px-3 py-2 font-medium">Who</th><th className="px-3 py-2 font-medium">What</th><th className="px-3 py-2 font-medium">Task / client</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-slate-100 last:border-0">
                <td className="px-5 py-2 whitespace-nowrap text-slate-500">{fmt(r.created_at, session.tz, 'dd MMM yyyy HH:mm:ss')}</td>
                <td className="px-3 py-2"><span className="flex items-center gap-2"><Avatar name={r.actor?.full_name ?? 'System'} src={r.actor?.avatar_url} size={20} className="ring-0" />{r.actor?.full_name ?? 'System'}</span></td>
                <td className="px-3 py-2 text-slate-700">{r.action === 'status.changed' && r.to_status ? `${r.from_status ? STATUS_META[r.from_status].label : '—'} → ${STATUS_META[r.to_status].label}` : ACTIVITY_LABELS[r.action] ?? r.action}</td>
                <td className="px-3 py-2">{r.task ? <Link href={`/tasks/${r.task.id}`} className="text-navy-700 hover:underline">#{r.task.task_number} {r.task.title}</Link> : r.client ? <Link href={`/clients/${r.client.id}`} className="text-navy-700 hover:underline">{r.client.name}</Link> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-between border-t border-border px-5 py-3 text-sm">
        {page > 1 ? <Link href={`?page=${page - 1}`} className="text-navy-700 hover:underline">← Newer</Link> : <span />}
        {page * size < (count ?? 0) && <Link href={`?page=${page + 1}`} className="text-navy-700 hover:underline">Older →</Link>}
      </div>
    </Card>
  );
}
