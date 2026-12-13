'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { parseDrivePath, trashFile, trashTaskFolder } from '@/lib/google-drive';
import { getSession, can } from '@/lib/session';
import type { ActionResult, TaskStatus } from '@/lib/types';
import { friendlyDbError } from '@/lib/utils';

const uuid = z.string().uuid();
const optUuid = z.string().uuid().nullish().or(z.literal('').transform(() => null));

const taskInput = z.object({
  title: z.string().trim().min(1, 'Task title is required').max(200),
  category_id: z.string().uuid({ message: 'Task category is required' }),
  client_id: optUuid,
  project_id: optUuid,
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  deadline: z.string().datetime({ offset: true }).nullish(),
  instructions: z.string().max(10000).nullish(),
  description: z.string().max(20000).nullish(),
  notes: z.string().max(10000).nullish(),
  custom_fields: z.record(z.string(), z.unknown()).default({}),
  estimated_hours: z.number().min(0).max(1000).nullish(),
  primary_assignee_id: optUuid,
  assignee_ids: z.array(uuid).default([]),
  status: z.enum(['draft', 'assigned']).default('assigned'),
  template_id: optUuid,
  duplicated_from: optUuid,
  reference_links: z.array(z.object({ url: z.string().url('Reference link must be a valid URL'), name: z.string().optional() })).default([]),
  project_links: z.array(z.object({ url: z.string().url('Project files link must be a valid URL'), name: z.string().optional() })).max(10).default([]),
});
export type TaskInput = z.input<typeof taskInput>;

function firstIssue(e: z.ZodError) {
  return e.issues[0]?.message ?? 'Invalid input';
}

function revalidateTasks(id?: string) {
  revalidatePath('/', 'layout');
  if (id) revalidatePath(`/tasks/${id}`);
}

export async function createTaskAction(input: TaskInput): Promise<ActionResult<{ id: string; task_number: number }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Please sign in again.' };
  if (!can(session, 'tasks.create')) return { ok: false, error: 'You do not have permission to create tasks.' };
  const parsed = taskInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const p = parsed.data;
  if (p.status === 'assigned') {
    if (!can(session, 'tasks.assign')) return { ok: false, error: 'You can save drafts but not assign tasks.' };
    if (!p.assignee_ids.length && !p.primary_assignee_id) return { ok: false, error: 'Choose who this task is assigned to.' };
    if (!p.deadline) return { ok: false, error: 'Deadline is required.' };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_task', { p });
  if (error) return { ok: false, error: friendlyDbError(error) };
  const { data: t } = await supabase.from('tasks').select('task_number').eq('id', data).single();
  revalidateTasks();
  return { ok: true, data: { id: data as string, task_number: t?.task_number ?? 0 } };
}

export async function bulkCreateTasksAction(rows: TaskInput[]): Promise<ActionResult<{ created: number; failed: { index: number; error: string }[]; tasks: { index: number; id: string; task_number: number }[] }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Please sign in again.' };
  if (!can(session, 'tasks.assign')) return { ok: false, error: 'You do not have permission to assign tasks.' };
  if (!rows.length) return { ok: false, error: 'Add at least one task.' };
  if (rows.length > 100) return { ok: false, error: 'Bulk assign is limited to 100 tasks at a time.' };
  const supabase = await createClient();
  let created = 0;
  const failed: { index: number; error: string }[] = [];
  const made: { index: number; id: string }[] = [];
  for (let i = 0; i < rows.length; i++) {
    const parsed = taskInput.safeParse({ ...rows[i], status: 'assigned' });
    if (!parsed.success) { failed.push({ index: i, error: firstIssue(parsed.error) }); continue; }
    if (!parsed.data.deadline) { failed.push({ index: i, error: 'Deadline is required' }); continue; }
    const { data, error } = await supabase.rpc('create_task', { p: parsed.data });
    if (error) failed.push({ index: i, error: friendlyDbError(error) });
    else { created++; made.push({ index: i, id: data as string }); }
  }
  const numbers = new Map<string, number>();
  if (made.length) {
    const { data } = await supabase.from('tasks').select('id, task_number').in('id', made.map((m) => m.id));
    for (const t of data ?? []) numbers.set(t.id, t.task_number);
  }
  revalidateTasks();
  return { ok: true, data: { created, failed, tasks: made.map((m) => ({ ...m, task_number: numbers.get(m.id) ?? 0 })) } };
}

const updateInput = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  category_id: uuid.optional(),
  client_id: optUuid,
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
  deadline: z.string().datetime({ offset: true }).nullish(),
  instructions: z.string().max(10000).nullish(),
  description: z.string().max(20000).nullish(),
  notes: z.string().max(10000).nullish(),
  custom_fields: z.record(z.string(), z.unknown()).optional(),
  estimated_hours: z.number().min(0).max(1000).nullish(),
});

export async function updateTaskAction(id: string, input: z.input<typeof updateInput>): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Please sign in again.' };
  const parsed = updateInput.safeParse(input);
  if (!parsed.success || !uuid.safeParse(id).success) return { ok: false, error: parsed.success ? 'Invalid task' : firstIssue(parsed.error) };
  const supabase = await createClient();
  const { data: allowed } = await supabase.rpc('can_manage_task', { p_task: id });
  if (!allowed) return { ok: false, error: 'You do not have permission to edit this task.' };
  const patch = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined));
  const { data: cur } = await supabase.from('tasks').select('status').eq('id', id).single();
  if (cur && cur.status !== 'draft' && 'deadline' in patch && !patch.deadline) return { ok: false, error: 'Assigned tasks need a deadline.' };
  const { error } = await supabase.from('tasks').update(patch).eq('id', id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidateTasks(id);
  return { ok: true, message: 'Task updated' };
}

export async function changeStatusAction(id: string, status: TaskStatus, note?: string): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Please sign in again.' };
  if (!uuid.safeParse(id).success) return { ok: false, error: 'Invalid task' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('change_task_status', { p_task: id, p_status: status, p_note: note ?? null });
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidateTasks(id);
  return { ok: true };
}

export async function assignDraftAction(id: string): Promise<ActionResult> {
  const session = await getSession();
  if (!session || !can(session, 'tasks.assign')) return { ok: false, error: 'You do not have permission to assign tasks.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('assign_draft', { p_task: id });
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidateTasks(id);
  return { ok: true, message: 'Task assigned' };
}

export async function reassignTaskAction(id: string, primary: string, collaborators: string[]): Promise<ActionResult> {
  const session = await getSession();
  if (!session || !(can(session, 'tasks.reassign') || can(session, 'tasks.assign'))) {
    return { ok: false, error: 'You do not have permission to reassign tasks.' };
  }
  if (!uuid.safeParse(primary).success) return { ok: false, error: 'Choose a primary owner.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('reassign_task', {
    p_task: id, p_primary: primary, p_collaborators: collaborators.filter((c) => c !== primary),
  });
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidateTasks(id);
  return { ok: true, message: 'Task reassigned' };
}

export async function deleteTaskAction(id: string): Promise<ActionResult> {
  const session = await getSession();
  if (!session || !can(session, 'tasks.delete')) return { ok: false, error: 'You do not have permission to delete tasks.' };
  const supabase = await createClient();
  const { data: files } = await supabase.from('task_attachments').select('storage_path').eq('task_id', id).not('storage_path', 'is', null);
  const { error, count } = await supabase.from('tasks').delete({ count: 'exact' }).eq('id', id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  if (!count) return { ok: false, error: 'Task not found or not deletable.' };
  const paths = (files ?? []).map((f: { storage_path: string }) => f.storage_path);
  const supabasePaths = paths.filter((p) => !parseDrivePath(p));
  if (supabasePaths.length) await supabase.storage.from('task-files').remove(supabasePaths);
  if (paths.length > supabasePaths.length) await trashTaskFolder(id);   // moves the task's Drive folder to Drive's bin
  revalidateTasks();
  return { ok: true, message: 'Task deleted' };
}

/* ------------------------------------------------------------------ comments */
const commentInput = z.object({
  task_id: uuid,
  body: z.string().trim().min(1, 'Write a comment first').max(5000),
  parent_id: optUuid,
  is_internal: z.boolean().default(false),
  kind: z.enum(['comment', 'feedback', 'clarification']).default('comment'),
  mentions: z.array(uuid).max(20).default([]),
  links: z.array(z.object({ url: z.string().url(), name: z.string().optional() })).max(10).default([]),
  files: z.array(z.object({
    storage_path: z.string().min(1), file_name: z.string(), mime_type: z.string().nullish(), size_bytes: z.number().nullish(),
    duration_ms: z.number().int().min(0).max(3600000).nullish(),
    waveform: z.array(z.number().int().min(0).max(100)).max(64).nullish(),
  })).max(10).default([]),
});

export async function addCommentAction(input: z.input<typeof commentInput>): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Please sign in again.' };
  const parsed = commentInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const c = parsed.data;
  if ((c.is_internal || c.kind === 'feedback') && !can(session, 'reviews.approve')) {
    return { ok: false, error: 'Only reviewers can add feedback or internal notes.' };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from('task_comments').insert({
    task_id: c.task_id, author_id: session.userId, body: c.body, parent_id: c.parent_id ?? null,
    is_internal: c.is_internal, kind: c.kind, mentions: c.mentions,
  }).select('id').single();
  if (error) return { ok: false, error: friendlyDbError(error) };
  const attachments = [
    ...c.links.map((l) => ({ task_id: c.task_id, uploaded_by: session.userId, section: 'working', kind: 'link', file_name: l.name || l.url, external_url: l.url, comment_id: data.id })),
    ...c.files.filter((f) => f.storage_path.startsWith(`${c.task_id}/`)).map((f) => ({
      task_id: c.task_id, uploaded_by: session.userId, section: 'working', kind: 'file', file_name: f.file_name,
      storage_path: f.storage_path, mime_type: f.mime_type ?? null, size_bytes: f.size_bytes ?? null, comment_id: data.id,
      ...(f.duration_ms != null ? { duration_ms: f.duration_ms, waveform: f.waveform ?? null } : {}),
    })),
  ];
  if (attachments.length) {
    const { error: aErr } = await supabase.from('task_attachments').insert(attachments);
    if (aErr) return { ok: false, error: friendlyDbError(aErr) };
  }
  revalidatePath(`/tasks/${c.task_id}`);
  return { ok: true };
}

export async function deleteCommentAction(id: string, taskId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error, count } = await supabase.from('task_comments').delete({ count: 'exact' }).eq('id', id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  if (!count) return { ok: false, error: 'You can only delete your own comments.' };
  revalidatePath(`/tasks/${taskId}`);
  return { ok: true };
}

/* ------------------------------------------------------------------ attachments */
const attachmentInput = z.object({
  task_id: uuid,
  section: z.enum(['project', 'reference', 'working']),
  items: z.array(z.object({
    kind: z.enum(['file', 'link']),
    file_name: z.string().max(300).optional(),
    storage_path: z.string().optional(),
    external_url: z.string().url().optional(),
    mime_type: z.string().nullish(),
    size_bytes: z.number().nullish(),
  })).min(1).max(20),
});

export async function addAttachmentsAction(input: z.input<typeof attachmentInput>): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Please sign in again.' };
  const parsed = attachmentInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const a = parsed.data;
  const rows = a.items.map((i) => ({
    task_id: a.task_id, uploaded_by: session.userId, section: a.section, kind: i.kind,
    file_name: i.file_name || i.external_url || 'file',
    storage_path: i.kind === 'file' ? i.storage_path : null,
    external_url: i.kind === 'link' ? i.external_url : null,
    mime_type: i.mime_type ?? null, size_bytes: i.size_bytes ?? null,
  }));
  if (rows.some((r) => r.kind === 'file' && !r.storage_path?.startsWith(`${a.task_id}/`))) return { ok: false, error: 'Invalid file path' };
  const supabase = await createClient();
  const { error } = await supabase.from('task_attachments').insert(rows);
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidatePath(`/tasks/${a.task_id}`);
  return { ok: true, message: 'Added' };
}

export async function deleteAttachmentAction(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: att } = await supabase.from('task_attachments').select('task_id, storage_path').eq('id', id).maybeSingle();
  if (!att) return { ok: false, error: 'File not found' };
  const { error, count } = await supabase.from('task_attachments').delete({ count: 'exact' }).eq('id', id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  if (!count) return { ok: false, error: 'You cannot remove this file.' };
  const drive = parseDrivePath(att.storage_path);
  if (drive) await trashFile(drive.fileId);
  else if (att.storage_path) await supabase.storage.from('task-files').remove([att.storage_path]);
  revalidatePath(`/tasks/${att.task_id}`);
  return { ok: true };
}

export async function getFileUrlAction(attachmentId: string): Promise<ActionResult<{ url: string }>> {
  const supabase = await createClient();
  const { data: att } = await supabase.from('task_attachments').select('storage_path, external_url, file_name').eq('id', attachmentId).maybeSingle();
  if (!att) return { ok: false, error: 'File not found or access denied' };
  if (att.external_url) return { ok: true, data: { url: att.external_url } };
  if (parseDrivePath(att.storage_path)) return { ok: true, data: { url: `/api/files/${attachmentId}` } };
  const { data, error } = await supabase.storage.from('task-files').createSignedUrl(att.storage_path, 60 * 10, { download: att.file_name });
  if (error || !data) return { ok: false, error: error?.message ?? 'Could not create download link' };
  return { ok: true, data: { url: data.signedUrl } };
}

/* ------------------------------------------------------------------ submissions & review */
const submitInput = z.object({
  task_id: uuid,
  notes: z.string().max(5000).optional(),
  items: z.array(z.object({
    kind: z.enum(['file', 'link']),
    file_name: z.string().max(300).optional(),
    storage_path: z.string().optional(),
    external_url: z.string().url('Enter a valid link (https://…)').optional(),
    mime_type: z.string().nullish(),
    size_bytes: z.number().nullish(),
  })).min(1, 'Attach at least one file or link').max(30),
});

export async function submitWorkAction(input: z.input<typeof submitInput>): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Please sign in again.' };
  const parsed = submitInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const s = parsed.data;
  if (s.items.some((i) => i.kind === 'file' && !i.storage_path?.startsWith(`${s.task_id}/`))) return { ok: false, error: 'Invalid file path' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('submit_work', { p_task: s.task_id, p_notes: s.notes ?? null, p_items: s.items });
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidateTasks(s.task_id);
  return { ok: true, message: 'Submitted for review' };
}

export async function reviewSubmissionAction(submissionId: string, decision: 'approve' | 'revision', feedback?: string): Promise<ActionResult> {
  const session = await getSession();
  if (!session || !can(session, 'reviews.approve')) return { ok: false, error: 'You do not have permission to review work.' };
  if (decision === 'revision' && !feedback?.trim()) return { ok: false, error: 'Feedback is required when requesting a revision.' };
  const supabase = await createClient();
  const { data: sub } = await supabase.from('task_submissions').select('task_id').eq('id', submissionId).maybeSingle();
  const { error } = await supabase.rpc('review_submission', { p_submission: submissionId, p_decision: decision, p_feedback: feedback ?? null });
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidateTasks(sub?.task_id);
  return { ok: true, message: decision === 'approve' ? 'Approved' : 'Revision requested' };
}

/* ------------------------------------------------------------------ automation fallback */
export async function runScheduledJobsAction() {
  const supabase = await createClient();
  await supabase.rpc('run_scheduled_jobs');
}
