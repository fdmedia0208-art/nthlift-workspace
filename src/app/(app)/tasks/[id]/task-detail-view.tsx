'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowLeft, Building2, Copy, ExternalLink, FolderOpen, Link2, MoreHorizontal, Pencil, Play, Send, Trash2, Upload, Users, History, Lock, MessageCircle,
} from 'lucide-react';
import { groupTasksWhatsappMessage, taskWhatsappLink, whatsappShareLink } from '@/lib/whatsapp';
import { Avatar, Badge, Button, Card, CardHeader, Field, Input, Select, Textarea } from '@/components/ui/primitives';
import {
  Combobox, ConfirmDialog, Dialog, DialogBody, DialogContent, DialogFooter, DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger, MultiCombobox, Tabs, TabsContent, TabsList, TabsTrigger,
} from '@/components/ui/overlays';
import { CategoryIcon, DeadlineBadge, PriorityBadge } from '@/components/task-badges';
import { useApp } from '@/components/shell/app-context';
import { StatusMenu, SubmitWorkDialog, type TaskRef } from '@/components/tasks/task-actions';
import { CustomFieldsEditor, CustomFieldsView } from '@/components/tasks/custom-fields';
import { FilesPanel, SubmissionCard } from '@/components/tasks/task-files';
import { CommentsPanel } from '@/components/tasks/task-comments';
import { assignDraftAction, changeStatusAction, deleteTaskAction, reassignTaskAction, updateTaskAction } from '@/app/actions/tasks';
import type { TaskDetail } from '@/lib/data';
import type { FieldDef, PersonLite, TaskPriority, TaskStatus } from '@/lib/types';
import { ACTIVITY_LABELS, PRIORITIES, PRIORITY_META, STATUS_META } from '@/lib/constants';
import { linkProvider } from '@/lib/utils';
import { fmt, isoToZonedInput, timeAgo, zonedInputToIso } from '@/lib/dates';
import { isVoiceNote } from '@/components/tasks/voice-note';

export function TaskDetailView({ detail, canManage, canReview, tz }: { detail: TaskDetail; canManage: boolean; canReview: boolean; tz: string }) {
  const router = useRouter();
  const { session, can, lookups, openQuickAssign } = useApp();
  const { task, attachments, submissions, comments, activity, revisions } = detail;
  const refLinks = attachments.filter((a) => a.section === 'reference' && a.kind === 'link' && a.external_url);
  const refFiles = attachments.filter((a) => a.section === 'reference' && a.kind === 'file');
  const refUrls = refLinks.map((a) => a.external_url as string);
  const projectLinks = attachments.filter((a) => a.section === 'project' && a.kind === 'link' && a.external_url);
  const projectFiles = attachments.filter((a) => a.section === 'project' && a.kind === 'file');
  const projectUrls = projectLinks.map((a) => a.external_url as string);
  const assignees = (task.assignees as { is_primary: boolean; profile: PersonLite & { job_title?: string | null; phone?: string | null } }[])
    .filter((a) => a.profile).sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
  const assigneeIds = assignees.map((a) => a.profile.id);
  const isAssignee = assigneeIds.includes(session.userId);
  const status = task.status as TaskStatus;
  const ref: TaskRef = { id: task.id, task_number: task.task_number, title: task.title, status, revision_count: task.revision_count, assigneeIds };
  const schema = (task.category?.field_schema ?? []) as FieldDef[];

  const [submitOpen, setSubmitOpen] = React.useState(false);
  const [editOpen, setEditOpen] = React.useState(false);
  const [reassignOpen, setReassignOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const participants: PersonLite[] = React.useMemo(() => {
    const map = new Map<string, PersonLite>();
    for (const a of assignees) map.set(a.profile.id, a.profile);
    if (task.assigner) map.set(task.assigner.id, task.assigner);
    if (task.creator) map.set(task.creator.id, task.creator);
    for (const c of comments) if (c.author) map.set(c.author.id, c.author);
    for (const p of lookups?.people ?? []) map.set(p.id, p);
    return [...map.values()];
  }, [assignees, task, comments, lookups]);

  async function run(fn: () => Promise<{ ok: boolean; error?: string; message?: string }>, success?: string) {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    if (!r.ok) toast.error(r.error ?? 'Failed');
    else { if (success || r.message) toast.success(success ?? r.message); }
    return r.ok;
  }

  function duplicate() {
    openQuickAssign({
      title: `${task.title} (copy)`, category_id: task.category_id, client_id: task.client_id, priority: task.priority,
      instructions: task.instructions, description: task.description, notes: task.notes, custom_fields: task.custom_fields,
      primary_assignee_id: assignees.find((a) => a.is_primary)?.profile.id, assignee_ids: assigneeIds, duplicated_from: task.id,
      estimated_hours: task.estimated_hours,
    });
  }

  const canStart = isAssignee && ['assigned', 'acknowledged', 'revision_required'].includes(status);
  const canAck = isAssignee && status === 'assigned';
  const canSubmit = isAssignee && ['in_progress', 'revision_required', 'internal_review', 'resubmitted', 'acknowledged', 'assigned'].includes(status);
  const pendingCount = submissions.filter((s) => s.status === 'pending').length;

  return (
    <div className="space-y-5">
      <div>
        <button onClick={() => router.back()} className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> Back</button>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-2 text-sm text-slate-500">
              <span className="font-mono">#{task.task_number}</span>
              {task.category && <span className="inline-flex items-center gap-1"><CategoryIcon icon={task.category.icon} color={task.category.color} className="h-3.5 w-3.5" />{task.category.name}</span>}
              {task.client && (can('clients.manage') || can('tasks.view_all')
                ? <Link href={`/clients/${task.client.id}`} className="inline-flex items-center gap-1 hover:text-navy-700"><Building2 className="h-3.5 w-3.5" />{task.client.name}</Link>
                : <span className="inline-flex items-center gap-1"><Building2 className="h-3.5 w-3.5" />{task.client.name}</span>)}
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{task.title}</h1>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <StatusMenu task={ref} size="md" />
              <PriorityBadge priority={task.priority} labels={session.settings.priority_labels} />
              <DeadlineBadge deadline={task.deadline} status={status} tz={tz} />
              {task.revision_count > 0 && <Badge className="bg-orange-50 text-orange-700 ring-orange-200">{task.revision_count} revision round{task.revision_count > 1 ? 's' : ''}</Badge>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canAck && <Button variant="outline" loading={busy} onClick={() => run(() => changeStatusAction(task.id, 'acknowledged'), 'Acknowledged')}>Acknowledge</Button>}
            {canStart && <Button loading={busy} onClick={() => run(() => changeStatusAction(task.id, 'in_progress'), 'Task started')}><Play className="h-4 w-4" /> Start task</Button>}
            {canSubmit && !canStart && <Button onClick={() => setSubmitOpen(true)}><Upload className="h-4 w-4" /> {task.revision_count > 0 ? 'Upload revision' : 'Submit work'}</Button>}
            {canSubmit && canStart && status !== 'assigned' && <Button variant="outline" onClick={() => setSubmitOpen(true)}><Upload className="h-4 w-4" /> Upload</Button>}
            {status === 'draft' && canManage && <Button loading={busy} onClick={() => run(() => assignDraftAction(task.id))}><Send className="h-4 w-4" /> Assign now</Button>}
            {(canManage || can('tasks.create') || can('tasks.delete')) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="More actions"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                <DropdownMenuContent>
                  {canManage && <DropdownMenuItem onSelect={() => setEditOpen(true)}><Pencil className="h-4 w-4" /> Edit details & deadline</DropdownMenuItem>}
                  {(can('tasks.reassign') || (canManage && can('tasks.assign'))) && <DropdownMenuItem onSelect={() => setReassignOpen(true)}><Users className="h-4 w-4" /> Reassign</DropdownMenuItem>}
                  {can('tasks.create') && <DropdownMenuItem onSelect={duplicate}><Copy className="h-4 w-4" /> Duplicate</DropdownMenuItem>}
                  {can('tasks.create') && assigneeIds[0] && (
                    <DropdownMenuItem onSelect={() => openQuickAssign({ client_id: task.client_id, primary_assignee_id: assignees[0]?.profile.id, assignee_ids: [assignees[0]?.profile.id].filter(Boolean) as string[], category_id: task.category_id })}>
                      <Send className="h-4 w-4" /> New task for {assignees[0].profile.full_name.split(' ')[0]}
                    </DropdownMenuItem>
                  )}
                  {can('tasks.delete') && <><DropdownMenuSeparator /><DropdownMenuItem danger onSelect={() => setDeleteOpen(true)}><Trash2 className="h-4 w-4" /> Delete task</DropdownMenuItem></>}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-5">
          <Card>
            <CardHeader title="Brief" />
            <div className="space-y-5 px-5 py-4">
              {(projectLinks.length > 0 || projectFiles.length > 0) && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                  <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-emerald-800 uppercase"><FolderOpen className="h-3.5 w-3.5" /> Project files — photos / videos to use</h4>
                  <ul className="space-y-1.5">
                    {projectLinks.map((a) => (
                      <li key={a.id} className="flex items-center gap-2">
                        <a href={a.external_url!} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-sm font-medium text-emerald-800 underline-offset-2 hover:underline">
                          {linkProvider(a.external_url)} — <span className="font-normal text-slate-600">{a.external_url}</span>
                        </a>
                        <a href={a.external_url!} target="_blank" rel="noopener noreferrer" className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700">
                          Open <ExternalLink className="h-3 w-3" />
                        </a>
                      </li>
                    ))}
                  </ul>
                  {projectFiles.length > 0 && <p className="mt-2 text-xs text-slate-600">+ {projectFiles.length} uploaded file{projectFiles.length > 1 ? 's' : ''} — see the <b>Files</b> tab below.</p>}
                </div>
              )}
              {(refLinks.length > 0 || refFiles.length > 0) && (
                <div className="rounded-xl border border-navy-100 bg-navy-50/50 p-3">
                  <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-navy-800 uppercase"><Link2 className="h-3.5 w-3.5" /> Reference</h4>
                  <ul className="space-y-1.5">
                    {refLinks.map((a) => (
                      <li key={a.id} className="flex items-center gap-2">
                        <a href={a.external_url!} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-sm font-medium text-navy-700 underline-offset-2 hover:underline">
                          {linkProvider(a.external_url)} — <span className="font-normal text-slate-600">{a.external_url}</span>
                        </a>
                        <a href={a.external_url!} target="_blank" rel="noopener noreferrer" className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-navy-900 px-2.5 text-xs font-semibold text-white hover:bg-navy-800">
                          Open <ExternalLink className="h-3 w-3" />
                        </a>
                      </li>
                    ))}
                  </ul>
                  {refFiles.length > 0 && <p className="mt-2 text-xs text-slate-600">+ {refFiles.length} reference file{refFiles.length > 1 ? 's' : ''} — see the <b>Files</b> tab below.</p>}
                </div>
              )}
              {task.instructions ? <p className="text-[15px] leading-relaxed whitespace-pre-wrap text-slate-800">{task.instructions}</p>
                : refLinks.length + refFiles.length + projectLinks.length + projectFiles.length === 0 && <p className="text-sm text-slate-400">No instructions provided.</p>}
              {task.description && <div><h4 className="mb-1 text-xs font-semibold text-slate-500 uppercase">Description</h4><p className="text-sm whitespace-pre-wrap text-slate-700">{task.description}</p></div>}
              <CustomFieldsView schema={schema} values={task.custom_fields ?? {}} />
              {task.notes && <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700"><span className="font-medium">Notes: </span>{task.notes}</div>}
              {task.client && (task.client.brand_guidelines_url || task.client.reference_folder_url) && (
                <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-3 text-sm">
                  {task.client.brand_guidelines_url && <a href={task.client.brand_guidelines_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-navy-700 hover:underline">Client brand guidelines <ExternalLink className="h-3.5 w-3.5" /></a>}
                  {task.client.reference_folder_url && <a href={task.client.reference_folder_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-navy-700 hover:underline"><FolderOpen className="h-3.5 w-3.5" /> Client reference folder</a>}
                </div>
              )}
            </div>
          </Card>

          <Card>
            <Tabs defaultValue={pendingCount && canReview ? 'versions' : 'comments'}>
              <div className="px-5 pt-2">
                <TabsList className="border-0">
                  <TabsTrigger value="comments">Comments <span className="text-xs text-slate-400">{comments.length}</span></TabsTrigger>
                  <TabsTrigger value="versions">Submissions <span className="text-xs text-slate-400">{submissions.length}</span>{pendingCount > 0 && <span className="h-2 w-2 rounded-full bg-amber-500" />}</TabsTrigger>
                  <TabsTrigger value="files">Files <span className="text-xs text-slate-400">{attachments.filter((a) => !isVoiceNote(a)).length}</span></TabsTrigger>
                </TabsList>
              </div>
              <div className="border-t border-border px-5 py-4">
                <TabsContent value="comments"><CommentsPanel taskId={task.id} comments={comments} attachments={attachments} participants={participants} isAssignee={isAssignee} /></TabsContent>
                <TabsContent value="versions">
                  {submissions.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">No work submitted yet.{isAssignee && ' Use “Submit work” when you’re ready.'}</p> : (
                    <div className="space-y-3">
                      {submissions.map((s, i) => <SubmissionCard key={s.id} s={s} attachments={attachments} canReview={canReview} taskId={task.id} defaultOpen={i === 0 || s.status === 'pending'} />)}
                    </div>
                  )}
                  {revisions.length > 0 && (
                    <div className="mt-5">
                      <h4 className="mb-2 text-xs font-semibold text-slate-500 uppercase">Revision rounds</h4>
                      <ol className="space-y-2">
                        {revisions.map((r) => (
                          <li key={r.id} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
                            <div className="mb-0.5 flex justify-between text-xs text-slate-500"><span className="font-semibold text-slate-700">Round {r.round_number}</span><span>{fmt(r.created_at, tz, 'dd MMM, HH:mm')} · {r.resolved_at ? 'resubmitted' : 'open'}</span></div>
                            <p className="whitespace-pre-wrap text-slate-700">{r.feedback}</p>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </TabsContent>
                <TabsContent value="files"><FilesPanel taskId={task.id} attachments={attachments} submissions={submissions} canManage={canManage} /></TabsContent>
              </div>
            </Tabs>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader title="Details" />
            <dl className="space-y-3.5 px-5 py-4 text-sm">
              <div>
                <dt className="mb-1.5 text-xs font-medium text-slate-500">Assigned to</dt>
                <dd className="space-y-2">
                  {assignees.length === 0 && <span className="text-slate-400">Nobody yet</span>}
                  {assignees.map((a) => (
                    <div key={a.profile.id} className="flex items-center gap-2">
                      <Avatar name={a.profile.full_name} src={a.profile.avatar_url} size={26} className="ring-0" />
                      <span className="font-medium text-slate-800">{a.profile.full_name}</span>
                      <span className="text-xs text-slate-400">{a.is_primary ? 'Owner' : 'Collaborator'}</span>
                      {(canManage || canReview) && a.profile.id !== session.userId && (() => {
                        const wa = taskWhatsappLink(a.profile.phone, {
                          recipientName: a.profile.full_name, taskNumber: task.task_number, title: task.title, clientName: task.client?.name,
                          deadline: task.deadline, priority: task.priority, taskId: task.id, tz, links: refUrls, files: projectUrls,
                        });
                        return wa ? (
                          <a href={wa} target="_blank" rel="noopener noreferrer" title={`Send on WhatsApp to ${a.profile.full_name}`}
                            className="ml-auto inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100">
                            <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                          </a>
                        ) : (
                          <span className="ml-auto text-[11px] text-slate-400" title="Add their WhatsApp number in Settings → Users">No WhatsApp no.</span>
                        );
                      })()}
                    </div>
                  ))}
                  {(canManage || canReview) && assignees.length > 0 && (
                    <a
                      href={whatsappShareLink(groupTasksWhatsappMessage({ tz, tasks: [{
                        assigneeName: assignees.map((a) => a.profile.full_name.split(' ')[0]).join(' & '),
                        taskNumber: task.task_number, title: task.title, clientName: task.client?.name,
                        deadline: task.deadline, priority: task.priority, taskId: task.id, links: refUrls, files: projectUrls,
                      }] }))}
                      target="_blank" rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                    >
                      <Users className="h-3.5 w-3.5" /> Post to team group
                    </a>
                  )}
                </dd>
              </div>
              <Row label="Assigned by" value={task.assigner?.full_name ?? (task.status === 'draft' ? 'Not assigned yet' : '—')} />
              {task.assigned_at && <Row label="Assigned on" value={fmt(task.assigned_at, tz, 'EEE dd MMM yyyy, HH:mm')} />}
              {(() => {
                // the current owner was handed the task by someone else after it was first assigned
                const primary = (task.assignees as { is_primary: boolean; assigned_at: string; handed_by: PersonLite | null }[]).find((a) => a.is_primary);
                return primary?.handed_by && task.assigner && primary.handed_by.id !== task.assigner.id
                  ? <Row label="Reassigned by" value={`${primary.handed_by.full_name} · ${fmt(primary.assigned_at, tz, 'dd MMM yyyy, HH:mm')}`} />
                  : null;
              })()}
              <Row label="Deadline" value={fmt(task.deadline, tz, 'EEE dd MMM yyyy, HH:mm')} />
              <Row label="Created" value={`${fmt(task.created_at, tz, 'dd MMM yyyy, HH:mm')} by ${task.creator?.full_name ?? '—'}`} />
              {task.started_at && <Row label="Started" value={fmt(task.started_at, tz, 'dd MMM, HH:mm')} />}
              {task.submitted_at && <Row label="Last submitted" value={fmt(task.submitted_at, tz, 'dd MMM, HH:mm')} />}
              {task.approved_at && <Row label="Approved" value={fmt(task.approved_at, tz, 'dd MMM, HH:mm')} />}
              {task.completed_at && <Row label="Completed" value={fmt(task.completed_at, tz, 'dd MMM yyyy, HH:mm')} />}
              <Row label="Estimated effort" value={`${task.estimated_hours ?? task.category?.estimated_hours ?? '—'} h`} />
              {submissions.some((s) => s.is_locked) && <div className="flex items-center gap-1.5 text-xs text-emerald-700"><Lock className="h-3.5 w-3.5" /> Approved version locked</div>}
            </dl>
          </Card>

          <Card>
            <CardHeader title={<span className="inline-flex items-center gap-1.5"><History className="h-4 w-4 text-slate-400" /> Activity</span>} />
            <ol className="relative max-h-[520px] space-y-0 overflow-y-auto px-5 py-3 scroll-thin">
              {activity.map((a) => (
                <li key={a.id} className="relative border-l border-slate-200 pb-3.5 pl-4 last:pb-0">
                  <span className="absolute top-1.5 -left-[4.5px] h-2 w-2 rounded-full bg-slate-300" />
                  <div className="text-[13px] text-slate-700">
                    <span className="font-medium text-slate-900">{a.actor?.full_name ?? 'System'}</span>{' '}
                    {a.action === 'status.changed' && a.to_status
                      ? <>moved {a.from_status ? <>from <b className="font-medium">{STATUS_META[a.from_status].label}</b> </> : ''}to <b className="font-medium">{STATUS_META[a.to_status].label}</b></>
                      : ACTIVITY_LABELS[a.action] ?? a.action}
                    {typeof a.details?.name === 'string' && a.action.startsWith('assignee') && <> · {a.details.name}</>}
                    {typeof a.details?.file_name === 'string' && <> · <span className="text-slate-500">{a.details.file_name}</span></>}
                    {typeof a.details?.label === 'string' && <> · {a.details.label}</>}
                  </div>
                  <div className="text-[11px] text-slate-400" title={fmt(a.created_at, tz)}>{fmt(a.created_at, tz, 'dd MMM, HH:mm')} · {timeAgo(a.created_at)}</div>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      {isAssignee && <SubmitWorkDialog open={submitOpen} onOpenChange={setSubmitOpen} task={ref} />}
      {canManage && editOpen && <EditTaskDialog detail={detail} tz={tz} onClose={() => setEditOpen(false)} />}
      {reassignOpen && <ReassignDialog taskId={task.id} current={assignees} onClose={() => setReassignOpen(false)} />}
      <ConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} danger title="Delete this task?" confirmLabel="Delete permanently" loading={busy}
        description="This removes the task, its comments, files and history. This cannot be undone."
        onConfirm={async () => { setBusy(true); const r = await deleteTaskAction(task.id); setBusy(false); if (!r.ok) toast.error(r.error); else { toast.success('Task deleted'); router.push('/tasks'); } }} />
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return <div className="flex justify-between gap-4"><dt className="text-slate-500">{label}</dt><dd className="text-right font-medium text-slate-800">{value}</dd></div>;
}

function EditTaskDialog({ detail, tz, onClose }: { detail: TaskDetail; tz: string; onClose: () => void }) {
  const router = useRouter();
  const { lookups } = useApp();
  const t = detail.task;
  const [form, setForm] = React.useState({
    title: t.title as string, client_id: (t.client_id ?? '') as string, category_id: t.category_id as string, priority: t.priority as TaskPriority,
    deadline: isoToZonedInput(t.deadline, tz), instructions: t.instructions ?? '', description: t.description ?? '', notes: t.notes ?? '',
    estimated_hours: t.estimated_hours != null ? String(t.estimated_hours) : '', custom_fields: (t.custom_fields ?? {}) as Record<string, unknown>,
  });
  const [busy, setBusy] = React.useState(false);
  const cat = lookups?.categories.find((c) => c.id === form.category_id);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  async function save() {
    setBusy(true);
    const r = await updateTaskAction(t.id, {
      title: form.title, client_id: form.client_id || null, category_id: form.category_id, priority: form.priority,
      deadline: form.deadline ? zonedInputToIso(form.deadline, tz) : null, instructions: form.instructions || null,
      description: form.description || null, notes: form.notes || null, custom_fields: form.custom_fields,
      estimated_hours: form.estimated_hours ? Number(form.estimated_hours) : null,
    });
    setBusy(false);
    if (!r.ok) { toast.error(r.error); return; }
    toast.success('Task updated — assignees are notified of deadline / urgency changes');
    onClose();  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Edit task" size="lg">
        <DialogBody className="space-y-4">
          <Field label="Title" required><Input value={form.title} onChange={(e) => set({ title: e.target.value })} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Client">
              <Select value={form.client_id} onChange={(e) => set({ client_id: e.target.value })}>
                <option value="">No client</option>
                {lookups?.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Category">
              <Select value={form.category_id} onChange={(e) => set({ category_id: e.target.value })}>
                {lookups?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Deadline" hint={tz}><Input type="datetime-local" value={form.deadline} onChange={(e) => set({ deadline: e.target.value })} /></Field>
            <Field label="Priority">
              <Select value={form.priority} onChange={(e) => set({ priority: e.target.value as TaskPriority })}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_META[p].label}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Instructions"><Textarea rows={4} value={form.instructions} onChange={(e) => set({ instructions: e.target.value })} /></Field>
          {cat && <CustomFieldsEditor schema={cat.field_schema} values={form.custom_fields} onChange={(v) => set({ custom_fields: v })} />}
          <Field label="Description"><Textarea rows={3} value={form.description} onChange={(e) => set({ description: e.target.value })} /></Field>
          <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
            <Field label="Notes"><Input value={form.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
            <Field label="Estimated hours"><Input type="number" min={0} step={0.5} value={form.estimated_hours} onChange={(e) => set({ estimated_hours: e.target.value })} /></Field>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={busy}>Save changes</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReassignDialog({ taskId, current, onClose }: { taskId: string; current: { is_primary: boolean; profile: PersonLite }[]; onClose: () => void }) {
  const router = useRouter();
  const { lookups } = useApp();
  const [primary, setPrimary] = React.useState<string | null>(current.find((c) => c.is_primary)?.profile.id ?? null);
  const [collabs, setCollabs] = React.useState<string[]>(current.filter((c) => !c.is_primary).map((c) => c.profile.id));
  const [busy, setBusy] = React.useState(false);
  const opts = (lookups?.people ?? []).map((p) => ({ value: p.id, label: p.full_name, hint: p.job_title ?? undefined }));
  async function save() {
    if (!primary) { toast.error('Choose a primary owner'); return; }
    setBusy(true);
    const r = await reassignTaskAction(taskId, primary, collabs);
    setBusy(false);
    if (!r.ok) { toast.error(r.error); return; }
    toast.success('Task reassigned — everyone affected has been notified');
    onClose();  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Reassign task" description="Removed people lose access; new people are notified.">
        <DialogBody className="space-y-4">
          <Field label="Primary owner" required><Combobox options={opts} value={primary} onChange={(v) => { setPrimary(v); setCollabs((c) => c.filter((x) => x !== v)); }} /></Field>
          <Field label="Collaborators"><MultiCombobox options={opts.filter((o) => o.value !== primary)} values={collabs} onChange={setCollabs} placeholder="Optional" /></Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={busy}>Reassign</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
