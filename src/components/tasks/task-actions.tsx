'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ChevronDown, Link2, MessageSquarePlus, Paperclip, Play, Plus, Upload, X } from 'lucide-react';
import { Button, Checkbox, Field, Input, Textarea } from '@/components/ui/primitives';
import { Dialog, DialogBody, DialogContent, DialogFooter, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/overlays';
import { StatusBadge } from '@/components/task-badges';
import { useApp } from '@/components/shell/app-context';
import { addCommentAction, changeStatusAction, reviewSubmissionAction, submitWorkAction } from '@/app/actions/tasks';
import { uploadTaskFile, type UploadedFile } from '@/lib/upload';
import { ACCEPTED_FILE_TYPES, FEEDBACK_SUGGESTIONS, STATUS_META, DRIVE_MAX_UPLOAD_MB } from '@/lib/constants';
import type { TaskStatus } from '@/lib/types';
import { cn, formatBytes } from '@/lib/utils';

export interface TaskRef {
  id: string;
  task_number: number;
  title: string;
  status: TaskStatus;
  revision_count: number;
  assigneeIds: string[];
}

/** Which statuses the current user may move a task to (mirrors the server rules; the server re-checks). */
export function allowedTransitions(task: TaskRef, ctx: { userId: string; canManage: boolean; canReview: boolean }): TaskStatus[] {
  const isAssignee = task.assigneeIds.includes(ctx.userId);
  const out = new Set<TaskStatus>();
  if (ctx.canManage) ['assigned', 'acknowledged', 'in_progress'].forEach((s) => out.add(s as TaskStatus));
  if (ctx.canManage && task.status === 'assigned') out.add('draft');
  if (isAssignee) {
    if (task.status === 'assigned') { out.add('acknowledged'); out.add('in_progress'); }
    if (task.status === 'acknowledged' || task.status === 'revision_required') out.add('in_progress');
  }
  if (ctx.canReview && !isAssignee && task.status !== 'draft') {
    if (task.status === 'approved') out.add('completed');
    else if (task.status !== 'completed') out.add('approved');
    if (['internal_review', 'resubmitted', 'in_progress', 'acknowledged', 'assigned'].includes(task.status)) out.add('revision_required');
  }
  out.delete(task.status);
  return [...out];
}

export function useTaskPermissions() {
  const { session, can } = useApp();
  return {
    userId: session.userId,
    canManage: can('tasks.edit_any') || can('tasks.assign'),
    canReview: can('reviews.approve'),
  };
}

export function StatusMenu({ task, size = 'sm', align = 'start' }: { task: TaskRef; size?: 'sm' | 'md'; align?: 'start' | 'end' }) {
  const router = useRouter();
  const { session } = useApp();
  const perms = useTaskPermissions();
  const options = allowedTransitions(task, perms);
  const [revisionOpen, setRevisionOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  // Show the new status instantly; the server confirms in the background.
  const [shown, setShown] = React.useState<TaskStatus>(task.status);
  React.useEffect(() => setShown(task.status), [task.status]);

  async function move(s: TaskStatus) {
    if (s === 'revision_required') { setRevisionOpen(true); return; }
    const before = shown;
    setShown(s);
    setBusy(true);
    const r = await changeStatusAction(task.id, s);
    setBusy(false);
    if (!r.ok) { setShown(before); toast.error(r.error); }
    else { toast.success(`Moved to ${STATUS_META[s].label}`); }
  }

  if (!options.length) return <StatusBadge status={shown} labels={session.settings.status_labels} />;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger disabled={busy} className={cn('inline-flex items-center gap-1 rounded-md outline-none', size === 'md' && 'text-sm')} aria-label="Change status">
          <StatusBadge status={shown} labels={session.settings.status_labels} className={cn('cursor-pointer', busy && 'opacity-70')} />
          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align={align}>
          <DropdownMenuLabel>Move to</DropdownMenuLabel>
          {options.map((s) => (
            <DropdownMenuItem key={s} onSelect={() => move(s)}>
              <span className={cn('h-2 w-2 rounded-full', STATUS_META[s].dot)} />
              {session.settings.status_labels[s] || STATUS_META[s].label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <RevisionDialog open={revisionOpen} onOpenChange={setRevisionOpen} taskId={task.id} />
    </>
  );
}

export function RevisionDialog({ open, onOpenChange, taskId, submissionId, onDone }: {
  open: boolean; onOpenChange: (o: boolean) => void; taskId: string; submissionId?: string; onDone?: () => void;
}) {
  const router = useRouter();
  const [feedback, setFeedback] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  async function send() {
    if (!feedback.trim()) { toast.error('Feedback is required when requesting a revision.'); return; }
    setBusy(true);
    const r = submissionId
      ? await reviewSubmissionAction(submissionId, 'revision', feedback)
      : await changeStatusAction(taskId, 'revision_required', feedback);
    setBusy(false);
    if (!r.ok) { toast.error(r.error); return; }
    toast.success('Revision requested — the assignee has been notified');
    setFeedback('');
    onOpenChange(false);
    onDone?.();
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Request revision" description="Feedback is required so the assignee knows exactly what to change.">
        <DialogBody className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {FEEDBACK_SUGGESTIONS.map((s) => (
              <button key={s} type="button" onClick={() => setFeedback((f) => (f ? `${f.trimEnd()}\n• ${s}` : `• ${s}`))}
                className="rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50">+ {s}</button>
            ))}
          </div>
          <Textarea rows={6} autoFocus value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="What needs to change?" />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="danger" onClick={send} loading={busy}>Request revision</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ submit work */
export function SubmitWorkDialog({ open, onOpenChange, task }: { open: boolean; onOpenChange: (o: boolean) => void; task: TaskRef }) {
  const router = useRouter();
  const { session } = useApp();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [files, setFiles] = React.useState<File[]>([]);
  const [links, setLinks] = React.useState<string[]>(['']);
  const [notes, setNotes] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [progress, setProgress] = React.useState<string | null>(null);
  const isRevision = task.revision_count > 0;
  const onDrive = !!session.settings.drive_enabled;
  const maxMb = onDrive ? DRIVE_MAX_UPLOAD_MB : session.settings.max_upload_mb;

  async function submit() {
    const cleanLinks = links.map((l) => l.trim()).filter(Boolean);
    if (!files.length && !cleanLinks.length) { toast.error('Attach at least one file or link.'); return; }
    const bad = cleanLinks.find((l) => !/^https?:\/\/\S+$/i.test(l));
    if (bad) { toast.error(`Not a valid link: ${bad}`); return; }
    setBusy(true);
    try {
      const uploaded: UploadedFile[] = [];
      for (let i = 0; i < files.length; i++) {
        const label = `Uploading ${i + 1} of ${files.length}: ${files[i].name}`;
        setProgress(label);
        uploaded.push(await uploadTaskFile(task.id, isRevision ? 'revision' : 'final', files[i], maxMb,
          (f) => setProgress(`${label} — ${Math.round(f * 100)}%`)));
      }
      setProgress('Submitting…');
      const r = await submitWorkAction({
        task_id: task.id, notes,
        items: [...uploaded, ...cleanLinks.map((url) => ({ kind: 'link' as const, external_url: url, file_name: url }))],
      });
      if (!r.ok) throw new Error(r.error);
      toast.success('Work submitted for review — your manager has been notified');
      setFiles([]); setLinks(['']); setNotes('');
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message, { duration: 8000 });
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent title={isRevision ? `Upload revision ${task.revision_count}` : 'Submit work for review'} description={`#${task.task_number} ${task.title}`}>
        <DialogBody className="space-y-4">
          <Field label="Files" hint={onDrive ? 'MP4, MOV, JPG, PNG, PDF, PSD, AI, ZIP, DOCX… up to 5 GB each — saved to the company Google Drive.' : `MP4, MOV, JPG, PNG, PDF, PSD, AI, ZIP, DOCX… up to ${maxMb} MB each. For large videos use a link.`}>
            <div
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); setFiles((f) => [...f, ...Array.from(e.dataTransfer.files)]); }}
              className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-300 px-4 py-6 text-center hover:border-navy-400 hover:bg-navy-50/40"
            >
              <Upload className="h-5 w-5 text-slate-400" />
              <span className="text-sm font-medium text-slate-700">Drop files or click to browse</span>
            </div>
            <input ref={fileRef} type="file" multiple accept={ACCEPTED_FILE_TYPES} hidden onChange={(e) => { setFiles((f) => [...f, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} />
            {files.length > 0 && (
              <ul className="mt-2 space-y-1">
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-sm">
                    <Paperclip className="h-3.5 w-3.5 text-slate-400" />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <span className={cn('text-xs', f.size > maxMb * 1048576 ? 'font-semibold text-red-600' : 'text-slate-400')}>{formatBytes(f.size)}</span>
                    <button type="button" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))} aria-label="Remove"><X className="h-3.5 w-3.5 text-slate-400" /></button>
                  </li>
                ))}
              </ul>
            )}
          </Field>
          <Field label="Links" hint="Google Drive, Dropbox, OneDrive, Frame.io or any URL">
            <div className="space-y-2">
              {links.map((l, i) => (
                <div key={i} className="flex gap-2">
                  <div className="relative flex-1">
                    <Link2 className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input className="pl-8" type="url" placeholder="https://" value={l} onChange={(e) => setLinks((x) => x.map((v, j) => (j === i ? e.target.value : v)))} />
                  </div>
                  {links.length > 1 && <Button variant="ghost" size="icon" onClick={() => setLinks((x) => x.filter((_, j) => j !== i))} aria-label="Remove link"><X className="h-4 w-4" /></Button>}
                </div>
              ))}
              <button type="button" onClick={() => setLinks((x) => [...x, ''])} className="inline-flex items-center gap-1 text-xs font-medium text-navy-700 hover:underline"><Plus className="h-3.5 w-3.5" /> Add another link</button>
            </div>
          </Field>
          <Field label="Notes for the reviewer" hint="Optional">
            <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={isRevision ? 'What did you change?' : 'Anything the reviewer should know?'} />
          </Field>
          {progress && <p className="text-sm text-navy-700">{progress}</p>}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button onClick={submit} loading={busy}><Upload className="h-4 w-4" /> Submit for review</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ quick comment */
export function QuickCommentDialog({ open, onOpenChange, task }: { open: boolean; onOpenChange: (o: boolean) => void; task: TaskRef }) {
  const router = useRouter();
  const [body, setBody] = React.useState('');
  const [clarify, setClarify] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  async function send() {
    setBusy(true);
    const r = await addCommentAction({ task_id: task.id, body, kind: clarify ? 'clarification' : 'comment' });
    setBusy(false);
    if (!r.ok) { toast.error(r.error); return; }
    toast.success(clarify ? 'Clarification requested — your manager has been notified' : 'Comment added');
    setBody(''); setClarify(false); onOpenChange(false);  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Add comment" description={`#${task.task_number} ${task.title}`}>
        <DialogBody className="space-y-3">
          <Textarea autoFocus rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a comment or question…" />
          <Checkbox label="This is a question — request clarification from my manager" checked={clarify} onChange={(e) => setClarify(e.target.checked)} />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={send} loading={busy} disabled={!body.trim()}>Post</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ card quick actions */
export function TaskQuickActions({ task, compact }: { task: TaskRef; compact?: boolean }) {
  const router = useRouter();
  const { session } = useApp();
  const isAssignee = task.assigneeIds.includes(session.userId);
  const [submitOpen, setSubmitOpen] = React.useState(false);
  const [commentOpen, setCommentOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const canStart = isAssignee && ['assigned', 'acknowledged', 'revision_required'].includes(task.status);
  const canSubmit = isAssignee && ['assigned', 'acknowledged', 'in_progress', 'revision_required', 'internal_review', 'resubmitted'].includes(task.status);

  async function start() {
    setBusy(true);
    const r = await changeStatusAction(task.id, 'in_progress');
    setBusy(false);
    if (!r.ok) toast.error(r.error);
    else { toast.success('Task started'); }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {canStart && (
        <Button size="sm" onClick={start} loading={busy}><Play className="h-3.5 w-3.5" /> Start task</Button>
      )}
      {canSubmit && task.status !== 'assigned' && task.status !== 'acknowledged' && (
        <Button size="sm" variant={canStart ? 'outline' : 'primary'} onClick={() => setSubmitOpen(true)}>
          <Upload className="h-3.5 w-3.5" /> {task.status === 'revision_required' ? 'Upload revision' : 'Upload work'}
        </Button>
      )}
      <StatusMenu task={task} />
      <Button size="sm" variant="ghost" onClick={() => setCommentOpen(true)} aria-label="Add comment">
        <MessageSquarePlus className="h-3.5 w-3.5" />{!compact && ' Comment'}
      </Button>
      <SubmitWorkDialog open={submitOpen} onOpenChange={setSubmitOpen} task={task} />
      <QuickCommentDialog open={commentOpen} onOpenChange={setCommentOpen} task={task} />
    </div>
  );
}
