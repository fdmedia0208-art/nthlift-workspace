import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { fetchFileContent } from '@/lib/google-drive';
import { fileForViewer, friendlyStorageError } from '@/lib/storage';

export const maxDuration = 300;

// shown in the browser; anything else is always downloaded
const INLINE = /^(image\/(png|jpe?g|gif|webp|avif|bmp)|video\/(mp4|webm|quicktime|ogg)|audio\/|application\/pdf$|text\/plain$)/;

/**
 * Private file access: streams a Storage file from Google Drive to someone allowed to see that client
 * (no public Drive link). Supports Range so videos can be scrubbed. ?download=1 forces a download.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: 'File not found' }, { status: 404 });
  try {
    const f = await fileForViewer(session.userId, id);
    const upstream = await fetchFileContent(f.drive_id, req.headers.get('range'));
    if (upstream.status === 404) return NextResponse.json({ error: 'This file is no longer in Google Drive.' }, { status: 404 });
    if (!upstream.ok && upstream.status !== 206) return NextResponse.json({ error: 'Google Drive could not send the file. Try again shortly.' }, { status: 502 });
    const type = f.mime_type || 'application/octet-stream';
    const inline = INLINE.test(type) && !req.nextUrl.searchParams.get('download');
    const headers = new Headers({
      'Content-Type': type,
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',

      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    });
    // PDFs need the browser's PDF viewer, which a sandbox would block; everything else is sandboxed
    if (type !== 'application/pdf') headers.set('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'unsafe-inline'");
    for (const h of ['content-length', 'content-range', 'accept-ranges']) { const v = upstream.headers.get(h); if (v) headers.set(h, v); }
    if (!headers.has('accept-ranges')) headers.set('Accept-Ranges', 'bytes');
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch (e) {
    const { message, status } = friendlyStorageError(e);
    return NextResponse.json({ error: message }, { status });
  }
}
