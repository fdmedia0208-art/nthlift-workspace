import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { DriveNotConnected, chatFolder, startResumableUpload } from '@/lib/google-drive';

const body = z.object({
  channelId: z.string().uuid(),
  name: z.string().min(1).max(300),
  type: z.string().max(200).regex(/^audio\//, 'Only voice notes go to Drive from chat'),
  size: z.number().int().positive().max(50 * 1024 * 1024),
});

/** One-time Google Drive upload link for a Team Chat voice note (members of the conversation only). */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  if (!session.settings.drive_enabled) return NextResponse.json({ error: 'drive_off' }, { status: 409 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid upload request' }, { status: 400 });
  const b = parsed.data;

  const supabase = await createClient();
  const { data: member } = await supabase.from('chat_members').select('profile_id')
    .eq('channel_id', b.channelId).eq('profile_id', session.userId).maybeSingle();
  const { data: channel } = await supabase.from('chat_channels').select('id, kind, name, archived_at').eq('id', b.channelId).maybeSingle();
  if (!member || !channel) return NextResponse.json({ error: 'You are not a member of this conversation.' }, { status: 403 });
  if (channel.archived_at) return NextResponse.json({ error: 'This channel is archived' }, { status: 409 });

  try {
    const folderId = await chatFolder({ id: channel.id, kind: channel.kind, name: channel.name });
    const uploadUrl = await startResumableUpload({
      folderId, name: b.name, mimeType: b.type, size: b.size, chatChannelId: channel.id,
      origin: req.headers.get('origin') ?? req.nextUrl.origin,
    });
    return NextResponse.json({ uploadUrl });
  } catch (e) {
    const notConnected = e instanceof DriveNotConnected;
    console.error('Chat Drive upload session failed', e);
    return NextResponse.json({ error: notConnected ? 'drive_off' : (e as Error).message }, { status: notConnected ? 409 : 502 });
  }
}
