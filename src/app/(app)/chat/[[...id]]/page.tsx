import { requireSession, can } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { ChatApp } from '@/components/chat/chat-app';
import { CHAT_PAGE_SIZE, type ChatMessage, type ChatOverviewRow, type ChatPerson } from '@/lib/chat';

export const metadata = { title: 'Team Chat' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ChatPage({ params }: { params: Promise<{ id?: string[] }> }) {
  const session = await requireSession();
  const { id } = await params;
  const channelId = id?.[0] && UUID.test(id[0]) ? id[0] : null;
  const supabase = await createClient();

  const [overview, people, messages] = await Promise.all([
    supabase.rpc('chat_overview'),
    supabase.from('profiles').select('id, full_name, avatar_url, job_title, is_active').order('full_name'),
    channelId
      ? supabase.from('chat_messages').select('*').eq('channel_id', channelId)
          .order('created_at', { ascending: false }).limit(CHAT_PAGE_SIZE)
      : Promise.resolve({ data: [] }),
  ]);

  return (
    <ChatApp
      me={session.userId}
      tz={session.tz}
      canModerate={can(session, 'users.manage')}
      maxUploadMb={session.settings.max_upload_mb}
      overview={(overview.data ?? []) as ChatOverviewRow[]}
      people={(people.data ?? []) as ChatPerson[]}
      channelId={channelId}
      initialMessages={((messages.data ?? []) as ChatMessage[]).reverse()}
      // Unknown or old links (deleted / no access) fall back to the list
      notFound={!!id?.[0] && !(overview.data ?? []).some((c: ChatOverviewRow) => c.channel_id === channelId)}
    />
  );
}
