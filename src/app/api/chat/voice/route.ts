import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { ensureWorkspaceShared, fetchFileContent, fileMeta, parseDrivePath } from '@/lib/google-drive';

export const maxDuration = 120;

/**
 * Plays a Team Chat voice note stored in Google Drive (?path=<storage_path>), or with &open=1
 * opens it in Google Drive. Only members of that conversation get it.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const ref = parseDrivePath(req.nextUrl.searchParams.get('path'));
  if (!ref) return NextResponse.json({ error: 'Not a Drive file' }, { status: 404 });
  const channelId = ref.taskId;

  const supabase = await createClient();
  const { data: member } = await supabase.from('chat_members').select('profile_id')
    .eq('channel_id', channelId).eq('profile_id', session.userId).maybeSingle();
  if (!member) return NextResponse.json({ error: 'File not found or access denied' }, { status: 404 });

  try {
    const meta = await fileMeta(ref.fileId);
    if (!meta || meta.trashed || meta.appProperties?.nthliftChat !== channelId) {
      return NextResponse.json({ error: 'This voice note is no longer in Google Drive.' }, { status: 404 });
    }
    if (req.nextUrl.searchParams.get('open')) {
      await ensureWorkspaceShared().catch(() => {});
      return NextResponse.redirect(`https://drive.google.com/file/d/${ref.fileId}/view`, 302);
    }
    const upstream = await fetchFileContent(ref.fileId, req.headers.get('range'));
    if (!upstream.ok && upstream.status !== 206) return NextResponse.json({ error: 'Google Drive could not send the file' }, { status: 502 });
    const type = meta.mimeType?.startsWith('audio/') ? meta.mimeType : 'audio/mp4';
    const headers = new Headers({ 'Content-Type': type, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    for (const h of ['content-length', 'content-range', 'accept-ranges']) { const v = upstream.headers.get(h); if (v) headers.set(h, v); }
    if (!headers.has('accept-ranges')) headers.set('Accept-Ranges', 'bytes');
    headers.set('Content-Security-Policy', "sandbox; default-src 'none'; media-src 'self' blob:");
    headers.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(meta.name)}`);
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch (e) {
    console.error('Chat voice note failed', e);
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
