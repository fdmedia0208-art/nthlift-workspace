'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { AtSign, CornerDownRight, HelpCircle, Link2, Lock, MessageSquare, Paperclip, Trash2, X } from 'lucide-react';
import { Avatar, Badge, Button, Checkbox, EmptyState, Input } from '@/components/ui/primitives';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/overlays';
import { useApp } from '@/components/shell/app-context';
import { addCommentAction, deleteCommentAction } from '@/app/actions/tasks';
import { uploadTaskFile } from '@/lib/upload';
import { timeAgo } from '@/lib/dates';
import type { Attachment, Comment, PersonLite } from '@/lib/types';
import { AttachmentRow } from './task-files';
import { MicButton, RecordingBar, VOICE_BODY, VoiceNotePlayer, isVoiceNote, useVoiceRecorder, type RecordedVoice } from './voice-note';
import { cn } from '@/lib/utils';

const KIND_BADGE: Record<string, { label: string; cls: string } | undefined> = {
  feedback: { label: 'Feedback', cls: 'bg-navy-50 text-navy-800 ring-navy-200' },
  clarification: { label: 'Question', cls: 'bg-sky-50 text-sky-800 ring-sky-200' },
  revision_request: { label: 'Revision request', cls: 'bg-orange-50 text-orange-800 ring-orange-200' },
};

function renderBody(body: string, people: PersonLite[]) {
  // highlight @Full Name mentions
  const names = people.map((p) => p.full_name).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!names.length) return body;
  const re = new RegExp(`(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}))`, 'g');
  return body.split(re).map((part, i) => (part.startsWith('@') && names.includes(part.slice(1))
    ? <span key={i} className="rounded bg-navy-50 px-0.5 font-medium text-navy-800">{part}</span> : <React.Fragment key={i}>{part}</React.Fragment>));
}

export function CommentsPanel({ taskId, comments, attachments, participants, isAssignee }: {
  taskId: string; comments: Comment[]; attachments: Attachment[]; participants: PersonLite[]; isAssignee: boolean;
}) {
  const roots = comments.filter((c) => !c.parent_id);
  const replies = (id: string) => comments.filter((c) => c.parent_id === id);
  return (
    <div>
      <Composer taskId={taskId} participants={participants} isAssignee={isAssignee} />
      {roots.length === 0 ? (
        <EmptyState icon={<MessageSquare className="h-5 w-5" />} title="No comments yet" description="Keep all task communication here instead of WhatsApp." />
      ) : (
        <ul className="mt-5 space-y-4">
          {roots.map((c) => (
            <li key={c.id}>
              <CommentItem c={c} attachments={attachments} participants={participants} taskId={taskId} />
              {replies(c.id).length > 0 && (
                <ul className="mt-3 ml-9 space-y-3 border-l-2 border-slate-100 pl-4">
                  {replies(c.id).map((r) => <li key={r.id}><CommentItem c={r} attachments={attachments} participants={participants} taskId={taskId} isReply /></li>)}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CommentItem({ c, attachments, participants, taskId, isReply }: { c: Comment; attachments: Attachment[]; participants: PersonLite[]; taskId: string; isReply?: boolean }) {
  const router = useRouter();
  const { session } = useApp();
  const [replying, setReplying] = React.useState(false);
  const all = attachments.filter((a) => a.comment_id === c.id);
  const voices = all.filter(isVoiceNote);
  const files = all.filter((a) => !isVoiceNote(a));
  const showBody = !(voices.length > 0 && c.body.trim() === VOICE_BODY);
  const badge = KIND_BADGE[c.kind];
  const mine = c.author?.id === session.userId;
  return (
    <div className={cn('flex gap-3', c.is_internal && 'rounded-lg bg-amber-50/60 p-2 -m-2')}>
      <Avatar name={c.author?.full_name} src={c.author?.avatar_url} size={isReply ? 24 : 30} className="ring-0" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold text-slate-900">{c.author?.full_name ?? 'Unknown'}</span>
          <span className="text-xs text-slate-400">{timeAgo(c.created_at)}</span>
          {badge && <Badge className={badge.cls}>{badge.label}</Badge>}
          {c.is_internal && <Badge className="bg-amber-100 text-amber-900 ring-amber-200"><Lock className="h-3 w-3" /> Internal note</Badge>}
        </div>
        {showBody && <p className="mt-1 text-sm whitespace-pre-wrap text-slate-700">{renderBody(c.body, participants)}</p>}
        {voices.length > 0 && (
          <div className="mt-1.5 space-y-1.5">
            {voices.map((a) => <VoiceNotePlayer key={a.id} a={a} avatar={{ name: c.author?.full_name, src: c.author?.avatar_url }} />)}
          </div>
        )}
        {files.length > 0 && <ul className="mt-2 space-y-1.5">{files.map((a) => <AttachmentRow key={a.id} a={a} />)}</ul>}
        <div className="mt-1 flex gap-3">
          {!isReply && <button onClick={() => setReplying((r) => !r)} className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-navy-700"><CornerDownRight className="h-3 w-3" /> Reply</button>}
          {mine && (c.kind === 'comment' || c.kind === 'clarification') && (
            <button onClick={async () => { if (!confirm('Delete this comment?')) return; const r = await deleteCommentAction(c.id, taskId); if (!r.ok) toast.error(r.error); }}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-red-600"><Trash2 className="h-3 w-3" /> Delete</button>
          )}
        </div>
        {replying && <div className="mt-2"><Composer taskId={taskId} participants={participants} parentId={c.id} onDone={() => setReplying(false)} compact /></div>}
      </div>
    </div>
  );
}

function Composer({ taskId, participants, parentId, isAssignee, onDone, compact }: {
  taskId: string; participants: PersonLite[]; parentId?: string; isAssignee?: boolean; onDone?: () => void; compact?: boolean;
}) {
  const router = useRouter();
  const { session, can } = useApp();
  const isReviewer = can('reviews.approve');
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [body, setBody] = React.useState('');
  const [kind, setKind] = React.useState<'comment' | 'feedback' | 'clarification'>('comment');
  const [internal, setInternal] = React.useState(false);
  const [files, setFiles] = React.useState<File[]>([]);
  const [link, setLink] = React.useState('');
  const [showLink, setShowLink] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [mentionOpen, setMentionOpen] = React.useState(false);
  const [voiceProgress, setVoiceProgress] = React.useState<number | null>(null);
  const recorder = useVoiceRecorder(sendVoice);

  async function sendVoice(v: RecordedVoice) {
    setVoiceProgress(0);
    try {
      const u = await uploadTaskFile(taskId, 'working', v.file, session.settings.max_upload_mb, (f) => setVoiceProgress(f));
      const r = await addCommentAction({
        task_id: taskId, body: VOICE_BODY, parent_id: parentId ?? null, kind: internal ? 'comment' : kind, is_internal: internal, mentions: [],
        files: [{ storage_path: u.storage_path, file_name: u.file_name, mime_type: u.mime_type, size_bytes: u.size_bytes, duration_ms: v.duration_ms, waveform: v.waveform }],
      });
      if (!r.ok) throw new Error(r.error);
      toast.success('Voice note sent');
      setKind('comment'); setInternal(false);
      onDone?.();
    } catch (e) { toast.error((e as Error).message); } finally { setVoiceProgress(null); }
  }

  async function send() {
    if (!body.trim()) return;
    setBusy(true);
    try {
      const uploaded = [];
      for (const f of files) uploaded.push(await uploadTaskFile(taskId, 'working', f, session.settings.max_upload_mb));
      const mentions = participants.filter((p) => body.includes(`@${p.full_name}`)).map((p) => p.id);
      const r = await addCommentAction({
        task_id: taskId, body, parent_id: parentId ?? null, kind: internal ? 'comment' : kind, is_internal: internal, mentions,
        links: link.trim() ? [{ url: link.trim() }] : [],
        files: uploaded.map((u) => ({ storage_path: u.storage_path, file_name: u.file_name, mime_type: u.mime_type, size_bytes: u.size_bytes })),
      });
      if (!r.ok) throw new Error(r.error);
      setBody(''); setFiles([]); setLink(''); setShowLink(false); setKind('comment'); setInternal(false);
      onDone?.();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white focus-within:border-navy-400 focus-within:ring-2 focus-within:ring-navy-500/10">
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') send(); }}
        rows={compact ? 2 : 3}
        placeholder={parentId ? 'Write a reply…' : 'Write a comment… use @ to mention someone'}
        className="block w-full resize-y rounded-t-xl px-3 py-2.5 text-sm outline-none placeholder:text-slate-400"
      />
      {(files.length > 0 || showLink) && (
        <div className="space-y-2 px-3 pb-2">
          {files.map((f, i) => (
            <span key={i} className="mr-1.5 inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs">
              {f.name}<button onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}><X className="h-3 w-3" /></button>
            </span>
          ))}
          {showLink && <Input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" className="h-8" />}
        </div>
      )}
      {recorder.state === 'recording' ? (
        <div className="border-t border-slate-100"><RecordingBar elapsed={recorder.elapsed} live={recorder.live} onCancel={recorder.cancel} onSend={recorder.send} /></div>
      ) : voiceProgress !== null ? (
        <div className="flex items-center gap-2 border-t border-slate-100 px-3 py-2.5 text-xs text-slate-500">
          <span>Sending voice note… {Math.round(voiceProgress * 100)}%</span>
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.max(4, voiceProgress * 100)}%` }} /></div>
        </div>
      ) : (
      <div className="flex flex-wrap items-center gap-1 border-t border-slate-100 px-2 py-1.5">
        <Popover open={mentionOpen} onOpenChange={setMentionOpen}>
          <PopoverTrigger className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Mention someone"><AtSign className="h-4 w-4" /></PopoverTrigger>
          <PopoverContent className="max-h-64 w-56 overflow-y-auto">
            {participants.map((p) => (
              <button key={p.id} onClick={() => { setBody((b) => `${b}${b && !b.endsWith(' ') ? ' ' : ''}@${p.full_name} `); setMentionOpen(false); }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-100">
                <Avatar name={p.full_name} src={p.avatar_url} size={20} className="ring-0" />{p.full_name}
              </button>
            ))}
          </PopoverContent>
        </Popover>
        <button onClick={() => fileRef.current?.click()} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Attach files"><Paperclip className="h-4 w-4" /></button>
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => { setFiles((f) => [...f, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} />
        <button onClick={() => setShowLink((s) => !s)} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Add link"><Link2 className="h-4 w-4" /></button>
        {!parentId && (
          <div className="ml-1 flex flex-wrap items-center gap-3">
            {isAssignee && !isReviewer && (
              <Checkbox label={<span className="inline-flex items-center gap-1 text-xs"><HelpCircle className="h-3.5 w-3.5" /> Request clarification</span>}
                checked={kind === 'clarification'} onChange={(e) => setKind(e.target.checked ? 'clarification' : 'comment')} />
            )}
            {isReviewer && (
              <>
                <Checkbox label={<span className="text-xs">Mark as feedback</span>} checked={kind === 'feedback'} disabled={internal} onChange={(e) => setKind(e.target.checked ? 'feedback' : 'comment')} />
                <Checkbox label={<span className="inline-flex items-center gap-1 text-xs"><Lock className="h-3 w-3" /> Internal note</span>} checked={internal} onChange={(e) => { setInternal(e.target.checked); if (e.target.checked) setKind('comment'); }} />
              </>
            )}
          </div>
        )}
        <div className="ml-auto flex gap-1">
          {onDone && <Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button>}
          {!body.trim() && files.length === 0 && !link.trim()
            ? <MicButton onClick={recorder.start} busy={recorder.state === 'starting'} disabled={busy} />
            : <Button size="sm" onClick={send} loading={busy} disabled={!body.trim()}>{parentId ? 'Reply' : 'Comment'}</Button>}
        </div>
      </div>
      )}
    </div>
  );
}
