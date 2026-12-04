import Link from 'next/link';
import { Bell } from 'lucide-react';
import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { fmt, timeAgo } from '@/lib/dates';
import { Card, EmptyState, PageHeader } from '@/components/ui/primitives';
import { MarkAllRead } from './mark-all';
import { cn } from '@/lib/utils';

export const metadata = { title: 'Notifications' };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requireSession();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1));
  const size = 40;
  const supabase = await createClient();
  const { data, count } = await supabase.from('notifications').select('*', { count: 'exact' })
    .eq('recipient_id', session.userId).order('created_at', { ascending: false }).range((page - 1) * size, page * size - 1);
  const items = data ?? [];
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Notifications" description="Everything that happened on your tasks." actions={<MarkAllRead />} />
      <Card>
        {items.length === 0 ? <EmptyState icon={<Bell className="h-5 w-5" />} title="No notifications yet" /> : (
          <ul className="divide-y divide-slate-100">
            {items.map((n: { id: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }) => (
              <li key={n.id}>
                <Link href={n.link ?? '#'} className={cn('flex gap-3 px-5 py-3.5 hover:bg-slate-50', !n.read_at && 'bg-navy-50/40')}>
                  <span className={cn('mt-2 h-2 w-2 shrink-0 rounded-full', n.read_at ? 'bg-slate-200' : 'bg-navy-600')} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-slate-900">{n.title}</span>
                    {n.body && <span className="block text-sm text-slate-600">{n.body}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-slate-400" title={fmt(n.created_at, session.tz)}>{timeAgo(n.created_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {(count ?? 0) > size && (
          <div className="flex justify-between border-t border-border px-5 py-3 text-sm">
            {page > 1 ? <Link href={`?page=${page - 1}`} className="text-navy-700 hover:underline">← Newer</Link> : <span />}
            {page * size < (count ?? 0) && <Link href={`?page=${page + 1}`} className="text-navy-700 hover:underline">Older →</Link>}
          </div>
        )}
      </Card>
    </div>
  );
}
