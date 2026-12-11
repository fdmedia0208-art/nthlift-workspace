import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { ensureWorkspaceShared, parseDrivePath, shareWithLink } from '@/lib/google-drive';

/**
 * Download a Drive-stored task file: checks the person can see the task, makes sure the file is
 * viewable by link, then hands the download to Google Drive. Works on phones (incl. the installed app)
 * and keeps big files off our server.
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
  return NextResponse.redirect(`https://drive.google.com/uc?export=download&id=${encodeURIComponent(ref.fileId)}`);
}
