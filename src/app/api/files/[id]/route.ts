import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { fetchFileContent, fileMeta, parseDrivePath } from '@/lib/google-drive';

export const maxDuration = 300;

/**
 * Opens / downloads a task file stored in Google Drive. Only people who can see the task
 * (row-level security on task_attachments) get the bytes; the file itself stays private in Drive.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const { id } = await params;
  const supabase = await createClient();
  const { data: att } = await supabase.from('task_attachments')
    .select('task_id, storage_path, file_name, mime_type').eq('id', id).maybeSingle();
  if (!att) return NextResponse.json({ error: 'File not found or access denied' }, { status: 404 });
  const ref = parseDrivePath(att.storage_path);
  if (!ref || ref.taskId !== att.task_id) return NextResponse.json({ error: 'Not a Drive file' }, { status: 404 });

  try {
    // The Drive file must really belong to this task (blocks pointing an attachment at someone else's file)
    const meta = await fileMeta(ref.fileId);
    if (!meta || meta.trashed || meta.appProperties?.nthliftTask !== att.task_id) {
      return NextResponse.json({ error: 'This file is no longer in Google Drive.' }, { status: 404 });
    }
    const upstream = await fetchFileContent(ref.fileId, req.headers.get('range'));
    if (!upstream.ok && upstream.status !== 206) {
      return NextResponse.json({ error: 'Google Drive could not send the file' }, { status: 502 });
    }
    const headers = new Headers();
    headers.set('Content-Type', att.mime_type || meta.mimeType || 'application/octet-stream');
    for (const h of ['content-length', 'content-range', 'accept-ranges']) {
      const v = upstream.headers.get(h); if (v) headers.set(h, v);
    }
    if (!headers.has('accept-ranges')) headers.set('Accept-Ranges', 'bytes');
    // Never render uploaded HTML/SVG/scripts on our site — download those instead
    const risky = /html|svg|xml|javascript|ecmascript/i.test(headers.get('Content-Type') ?? '');
    const disposition = req.nextUrl.searchParams.get('download') || risky ? 'attachment' : 'inline';
    headers.set('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'unsafe-inline'");
    headers.set('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(att.file_name)}`);
    headers.set('Cache-Control', 'private, max-age=600');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch (e) {
    console.error('Drive download failed', e);
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
