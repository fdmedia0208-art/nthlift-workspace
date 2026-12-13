'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { CheckCircle2, Download, ExternalLink, FileIcon, FileImage, FileVideo, Link2, Lock, Paperclip, Plus, Trash2, Upload } from 'lucide-react';
import { Avatar, Badge, Button, Input } from '@/components/ui/primitives';
import { Dialog, DialogBody, DialogContent, DialogFooter } from '@/components/ui/overlays';
import { useApp } from '@/components/shell/app-context';
import { addAttachmentsAction, deleteAttachmentAction, getFileUrlAction, reviewSubmissionAction, addCommentAction } from '@/app/actions/tasks';
import { RevisionDialog } from './task-actions';
import { isVoiceNote } from './voice-note';
import { uploadTaskFile } from '@/lib/upload';
import { fmt, timeAgo } from '@/lib/dates';
import type { Attachment, AttachmentSection, Submission } from '@/lib/types';
import { cn, formatBytes, linkProvider } from '@/lib/utils';

const SECTION_LABEL: Record<AttachmentSection, string> = {
  project: 'Project files', reference: 'Reference files', working: 'Working files', final: 'Final submission', revision: 'Revision files',
};

function FileGlyph({ a }: { a: Attachment }) {
  if (a.kind === 'link') return <Link2 className="h-4 w-4 text-sky-600" />;
  if (a.mime_type?.startsWith('video')) return <FileVideo className="h-4 w-4 text-violet-600" />;
  if (a.mime_type?.startsWith('image')) return <FileImage className="h-4 w-4 text-emerald-600" />;
  return <FileIcon className="h-4 w-4 text-slate-500" />;
}

/** Drive file id for files stored in Google Drive ('<task>/gdrive/<id>/<name>') */
function driveFileId(a: Attachment) {
  const m = a.storage_path ? /^[0-9a-f-]{36}\/gdrive\/([A-Za-z0-9_-]+)\//.exec(a.storage_path) : null;
  return m?.[1] ?? null;
}

export function AttachmentRow({ a, locked, canDelete }: { a: Attachment; locked?: boolean; canDelete?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const driveId = driveFileId(a);
  /** Phones: open the file in Google Drive. Computers: download it straight away. */
  function downloadDirect() {
    const phone = window.matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    window.open(`/api/files/${a.id}/${phone ? 'open' : 'download'}`, '_blank', 'noopener,noreferrer');
  }
  async function open() {
    setBusy(true);
    if (driveId) {
      // Opens the file in Google Drive (preview + Drive's own download button)
      setBusy(false);
      window.open(`/api/files/${a.id}/open`, '_blank', 'noopener,noreferrer');
      return;
    }
    const r = await getFileUrlAction(a.id);
    setBusy(false);
    if (!r.ok) { toast.error(r.error); return; }
    window.open(r.data!.url, '_blank', 'noopener,noreferrer');
  }
  async function remove() {
    if (!confirm(`Remove ${a.file_name}?`)) return;
    const r = await deleteAttachmentAction(a.id);
    if (!r.ok) toast.error(r.error); else { toast.success('Removed'); }
  }
  return (
    <li className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
      <FileGlyph a={a} />
      <div className="min-w-0 flex-1">
        <button onClick={open} disabled={busy} className="block max-w-full truncate text-left text-sm font-medium text-slate-900 hover:text-navy-800 hover:underline">
          {a.kind === 'link' ? linkProvider(a.external_url) + (a.file_name !== a.external_url ? ` · ${a.file_name}` : '') : a.file_name}
        </button>
        <div className="truncate text-xs text-slate-500">
          {a.kind === 'link' ? a.external_url : formatBytes(a.size_bytes)} · {a.uploader?.full_name ?? 'Unknown'} · {timeAgo(a.created_at)}
        </div>
      </div>
      {locked && <Lock className="h-3.5 w-3.5 text-emerald-600" aria-label="Locked (approved)" />}
      {driveId ? (
        <>
          <Button variant="ghost" size="sm" onClick={open} className="hidden px-2 text-xs sm:inline-flex" title="Open in Google Drive">
            <ExternalLink className="h-3.5 w-3.5" /> Drive
          </Button>
          <Button variant="ghost" size="icon" onClick={downloadDirect} aria-label="Download" title="Download">
            <Download className="h-4 w-4" />
          </Button>
        </>
      ) : (
        <Button variant="ghost" size="icon" onClick={open} aria-label={a.kind === 'link' ? 'Open link' : 'Download'}>
          {a.kind === 'link' ? <ExternalLink className="h-4 w-4" /> : <Download className="h-4 w-4" />}
        </Button>
      )}
      {canDelete && !locked && (
        <Button variant="ghost" size="icon" onClick={remove} aria-label="Remove"><Trash2 className="h-4 w-4 text-slate-400" /></Button>
      )}
    </li>
  );
}

export function FilesPanel({ taskId, attachments, submissions, canManage }: {
  taskId: string; attachments: Attachment[]; submissions: Submission[]; canManage: boolean;
}) {
  const { session } = useApp();
  const [addFor, setAddFor] = React.useState<'project' | 'reference' | 'working' | null>(null);
  const locked = new Set(submissions.filter((s) => s.is_locked).map((s) => s.id));
  const sections: AttachmentSection[] = ['project', 'reference', 'working', 'final', 'revision'];
  return (
    <div className="space-y-5">
      {sections.map((sec) => {
        const items = attachments.filter((a) => a.section === sec && !isVoiceNote(a));
        const addable = sec === 'reference' || sec === 'working' || (sec === 'project' && canManage);
        return (
          <div key={sec}>
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{SECTION_LABEL[sec]} <span className="font-normal text-slate-400">{items.length}</span></h4>
              {addable && <Button size="sm" variant="ghost" onClick={() => setAddFor(sec)}><Plus className="h-3.5 w-3.5" /> Add</Button>}
            </div>
            {items.length === 0 ? <p className="text-sm text-slate-400">{sec === 'final' || sec === 'revision' ? 'Submitted versions appear here.' : 'Nothing yet.'}</p> : (
              <ul className="space-y-1.5">
                {items.map((a) => (
                  <AttachmentRow key={a.id} a={a} locked={!!a.submission_id && locked.has(a.submission_id)}
                    canDelete={!a.submission_id && (a.uploader?.id === session.userId || canManage)} />
                ))}
              </ul>
            )}
          </div>
        );
      })}
      {addFor && <AddFilesDialog taskId={taskId} section={addFor} onClose={() => setAddFor(null)} />}
    </div>
  );
}

function AddFilesDialog({ taskId, section, onClose }: { taskId: string; section: 'project' | 'reference' | 'working'; onClose: () => void }) {
  const router = useRouter();
  const { session } = useApp();
  const ref = React.useRef<HTMLInputElement>(null);
  const [files, setFiles] = React.useState<File[]>([]);
  const [link, setLink] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  async function save() {
    if (!files.length && !link.trim()) return;
    if (link && !/^https?:\/\/\S+$/i.test(link.trim())) { toast.error('Links must start with https://'); return; }
    setBusy(true);
    try {
      const items = [];
      for (const f of files) items.push(await uploadTaskFile(taskId, section, f, session.settings.max_upload_mb));
      if (link.trim()) items.push({ kind: 'link' as const, external_url: link.trim(), file_name: link.trim() });
      const r = await addAttachmentsAction({ task_id: taskId, section, items });
      if (!r.ok) throw new Error(r.error);
      toast.success('Added'); onClose();    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent title={`Add ${SECTION_LABEL[section].toLowerCase()}`}>
        <DialogBody className="space-y-3">
          <Button variant="outline" onClick={() => ref.current?.click()}><Paperclip className="h-4 w-4" /> Choose files</Button>
          <input ref={ref} type="file" multiple hidden onChange={(e) => { setFiles((f) => [...f, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} />
          {files.map((f, i) => <div key={i} className="text-sm text-slate-700">{f.name} <span className="text-xs text-slate-400">{formatBytes(f.size)}</span></div>)}
          <Input type="url" placeholder="…or paste a Drive / Dropbox / OneDrive link" value={link} onChange={(e) => setLink(e.target.value)} />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={save} loading={busy}><Upload className="h-4 w-4" /> Add</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ submissions (versions) */
const SUB_BADGE: Record<Submission['status'], { label: string; cls: string }> = {
  pending: { label: 'Awaiting review', cls: 'bg-amber-50 text-amber-800 ring-amber-200' },
  approved: { label: 'Approved', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  revision_requested: { label: 'Revision requested', cls: 'bg-orange-50 text-orange-700 ring-orange-200' },
  superseded: { label: 'Superseded', cls: 'bg-slate-100 text-slate-600 ring-slate-200' },
};

export function SubmissionCard({ s, attachments, canReview, taskId, defaultOpen = true }: {
  s: Submission; attachments: Attachment[]; canReview: boolean; taskId: string; defaultOpen?: boolean;
}) {
  const router = useRouter();
  const { session } = useApp();
  const [revOpen, setRevOpen] = React.useState(false);
  const [fbOpen, setFbOpen] = React.useState(false);
  const [feedback, setFeedback] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const items = attachments.filter((a) => a.submission_id === s.id);
  const b = SUB_BADGE[s.status];

  async function approve() {
    setBusy(true);
    const r = await reviewSubmissionAction(s.id, 'approve', feedback || undefined);
    setBusy(false);
    if (!r.ok) toast.error(r.error); else { toast.success('Approved — the version is now locked'); }
  }
  async function sendFeedback() {
    if (!feedback.trim()) return;
    setBusy(true);
    const r = await addCommentAction({ task_id: taskId, body: feedback, kind: 'feedback' });
    setBusy(false);
    if (!r.ok) toast.error(r.error); else { toast.success('Feedback added'); setFeedback(''); setFbOpen(false); }
  }

  return (
    <details open={defaultOpen} className={cn('group rounded-xl border bg-white', s.status === 'approved' ? 'border-emerald-300' : s.status === 'pending' ? 'border-amber-300' : 'border-slate-200')}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-4 py-3">
        <span className="font-semibold text-slate-900">{s.status === 'approved' ? 'Final Approved Version' : s.label}</span>
        {s.status === 'approved' && <span className="text-xs text-slate-500">({s.label})</span>}
        <Badge className={b.cls}>{s.status === 'approved' && <Lock className="h-3 w-3" />}{b.label}</Badge>
        <span className="ml-auto flex items-center gap-1.5 text-xs text-slate-500">
          <Avatar name={s.submitter?.full_name} src={s.submitter?.avatar_url} size={18} className="ring-0" />
          {s.submitter?.full_name} · {fmt(s.created_at, session.tz, 'dd MMM, HH:mm')}
        </span>
      </summary>
      <div className="space-y-3 border-t border-slate-100 px-4 py-3">
        {s.notes && <p className="text-sm whitespace-pre-wrap text-slate-700">{s.notes}</p>}
        <ul className="space-y-1.5">{items.map((a) => <AttachmentRow key={a.id} a={a} locked={s.is_locked} />)}</ul>
        {s.review_feedback && (
          <div className={cn('rounded-lg px-3 py-2 text-sm', s.status === 'approved' ? 'bg-emerald-50 text-emerald-900' : 'bg-orange-50 text-orange-900')}>
            <div className="mb-0.5 text-xs font-semibold">{s.reviewer?.full_name ?? 'Reviewer'} · {s.reviewed_at ? fmt(s.reviewed_at, session.tz, 'dd MMM, HH:mm') : ''}</div>
            <p className="whitespace-pre-wrap">{s.review_feedback}</p>
          </div>
        )}
        {canReview && s.status === 'pending' && (
          <div className="space-y-2 rounded-lg bg-slate-50 p-3">
            {fbOpen && (
              <textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} rows={3} placeholder="Optional note (sent with approval) or feedback"
                className="input-base h-auto py-2" />
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="success" onClick={approve} loading={busy}><CheckCircle2 className="h-4 w-4" /> Approve</Button>
              <Button variant="outline" onClick={() => setRevOpen(true)}>Request revision</Button>
              {!fbOpen ? <Button variant="ghost" onClick={() => setFbOpen(true)}>Add feedback</Button>
                : <Button variant="ghost" onClick={sendFeedback} disabled={!feedback.trim() || busy}>Post feedback only</Button>}
            </div>
          </div>
        )}
      </div>
      <RevisionDialog open={revOpen} onOpenChange={setRevOpen} taskId={taskId} submissionId={s.id} />
    </details>
  );
}
