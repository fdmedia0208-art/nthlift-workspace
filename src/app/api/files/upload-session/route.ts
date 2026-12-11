import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { DriveNotConnected, startResumableUpload, taskFolder } from '@/lib/google-drive';
import { DRIVE_MAX_UPLOAD_MB } from '@/lib/constants';

const body = z.object({
  taskId: z.string().uuid(),
  section: z.enum(['project', 'reference', 'working', 'final', 'revision']),
  name: z.string().min(1).max(300),
  type: z.string().max(200).optional().default(''),
  size: z.number().int().positive(),
});

/**
 * Gives the browser a one-time Google Drive upload link for a file on a task the person can see.
 * The file bytes go straight from the browser to Google (not through this server).
 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  if (!session.settings.drive_enabled) return NextResponse.json({ error: 'drive_off' }, { status: 409 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid upload request' }, { status: 400 });
  const b = parsed.data;
  if (b.size > DRIVE_MAX_UPLOAD_MB * 1024 * 1024) {
    return NextResponse.json({ error: `${b.name} is larger than ${DRIVE_MAX_UPLOAD_MB / 1024} GB.` }, { status: 413 });
  }

  // Row-level security decides whether this person can see the task
  const supabase = await createClient();
  const { data: task } = await supabase.from('tasks')
    .select('id, task_number, title, client_id, client:clients(name)').eq('id', b.taskId).maybeSingle();
  if (!task) return NextResponse.json({ error: 'Task not found or you don’t have access.' }, { status: 403 });

  try {
    const folderId = await taskFolder({
      id: task.id, task_number: task.task_number, title: task.title, client_id: task.client_id,
      client_name: (task.client as unknown as { name: string } | null)?.name ?? null,
    });
    const origin = req.headers.get('origin') ?? req.nextUrl.origin;
    const uploadUrl = await startResumableUpload({
      folderId, name: b.name, mimeType: b.type || 'application/octet-stream', size: b.size,
      taskId: task.id, section: b.section, origin,
    });
    return NextResponse.json({ uploadUrl });
  } catch (e) {
    const notConnected = e instanceof DriveNotConnected;
    console.error('Drive upload session failed', e);
    return NextResponse.json({ error: notConnected ? 'drive_off' : (e as Error).message }, { status: notConnected ? 409 : 502 });
  }
}
