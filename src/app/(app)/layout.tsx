import { AppShell } from '@/components/shell/app-shell';
import { requireSession, can } from '@/lib/session';
import { getLookups, getUnreadCount } from '@/lib/data';
import { createClient } from '@/lib/supabase/server';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const supabase = await createClient();
  const [lookups, unread, review, chat] = await Promise.all([
    can(session, 'tasks.create') ? getLookups(session.userId) : Promise.resolve(null),
    getUnreadCount(session.userId),
    can(session, 'reviews.approve')
      ? supabase.from('tasks').select('id', { count: 'exact', head: true }).in('status', ['internal_review', 'resubmitted'])
      : Promise.resolve({ count: 0 }),
    supabase.rpc('chat_unread_count'),
  ]);
  return (
    <AppShell
      session={{
        userId: session.userId, profile: session.profile, permissions: session.permissions,
        settings: session.settings, tz: session.tz, isManager: session.isManager,
      }}
      lookups={lookups}
      unread={unread}
      reviewCount={review.count ?? 0}
      chatUnread={typeof chat.data === 'number' ? chat.data : 0}
    >
      {children}
    </AppShell>
  );
}
