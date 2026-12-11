import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { ensureWorkspaceShared, parseDrivePath, shareWithLink } from '@/lib/google-drive';

/**
 * "Open in Drive": checks the person can see the task, makes sure the file is viewable by link
 * (so nobody gets Drive's "You need access" page), then sends them straight to Google Drive.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL('/login', req.url));
  const { id } = await params;
  const supabase = await createClient();
  const { data: att } = await supabase.from('task_attachments').select('task_id, storage_path').eq('id', id).maybeSingle();
  const ref = parseDrivePath(att?.storage_path);
  if (!att || !ref || ref.taskId !== att.task_id) return NextResponse.json({ error: 'File not found or access denied' }, { status: 404 });

  try {
    await ensureWorkspaceShared();
  } catch (e) {
    console.error('Workspace link sharing failed, sharing the single file instead', e);
    await shareWithLink(ref.fileId).catch((err) => console.error('File link sharing failed', err));
  }
  return NextResponse.redirect(`https://drive.google.com/file/d/${ref.fileId}/view`);
}
