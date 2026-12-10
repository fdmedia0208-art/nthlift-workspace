'use client';
import { LinkListInput, cleanLinkList, looksLikeUrl } from './link-list-input';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ChevronDown, ExternalLink, FolderOpen, Link2, Paperclip, Sparkles, UserPlus, X, Zap, Users } from 'lucide-react';
import { Button, Checkbox, Field, Input, Kbd, Textarea, Avatar } from '@/components/ui/primitives';
import { Combobox, MultiCombobox, type ComboOption } from '@/components/ui/overlays';
import { CategoryIcon } from '@/components/task-badges';
import { CustomFieldsEditor } from './custom-fields';
import { createTaskAction, addAttachmentsAction, type TaskInput } from '@/app/actions/tasks';
import type { Lookups } from '@/lib/data';
import type { TaskPriority } from '@/lib/types';
import { PRIORITIES, PRIORITY_META } from '@/lib/constants';
import { deadlinePreset, zonedInputToIso, isoToZonedInput } from '@/lib/dates';
import { uploadTaskFile } from '@/lib/upload';
import { cn, linkProvider } from '@/lib/utils';
import { groupTasksWhatsappMessage, taskWhatsappLink, whatsappShareLink } from '@/lib/whatsapp';
import type { QuickAssignPrefill } from '@/components/shell/app-context';

interface Props {
  lookups: Lookups;
  tz: string;
  canAssign: boolean;
  maxUploadMb: number;
  prefill?: QuickAssignPrefill;
  onDone?: () => void;
  variant?: 'dialog' | 'page';
}

const DEADLINE_CHIPS = [
  { key: 'today', label: 'Today' },
  { key: 'tomorrow', label: 'Tomorrow' },
  { key: '3days', label: 'In 3 days' },
  { key: 'nextweek', label: 'Next week' },
] as const;

export function TaskForm({ lookups, tz, canAssign, maxUploadMb, prefill, onDone, variant = 'dialog' }: Props) {
  const router = useRouter();
  const titleRef = React.useRef<HTMLInputElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const initialAssignees = prefill?.assignee_ids ?? [];
  const [title, setTitle] = React.useState(prefill?.title ?? '');
  const [categoryId, setCategoryId] = React.useState<string | null>(prefill?.category_id ?? null);
  const [clientId, setClientId] = React.useState<string | null>(prefill?.client_id ?? null);
  const [primary, setPrimary] = React.useState<string | null>(prefill?.primary_assignee_id ?? initialAssignees[0] ?? null);
  const [collaborators, setCollaborators] = React.useState<string[]>(initialAssignees.filter((a) => a !== (prefill?.primary_assignee_id ?? initialAssignees[0])));
  const [showCollab, setShowCollab] = React.useState(collaborators.length > 0);
  const [deadline, setDeadline] = React.useState<string>(prefill?.deadline ? isoToZonedInput(prefill.deadline, tz) : '');
  const [priority, setPriority] = React.useState<TaskPriority>((prefill?.priority as TaskPriority) ?? 'normal');
  const [instructions, setInstructions] = React.useState(prefill?.instructions ?? '');
  const [refLink, setRefLink] = React.useState('');
  const [projectLinks, setProjectLinks] = React.useState<string[]>(['']);
  const [files, setFiles] = React.useState<File[]>([]);
  const [customFields, setCustomFields] = React.useState<Record<string, unknown>>((prefill?.custom_fields as Record<string, unknown>) ?? {});
  const [description, setDescription] = React.useState(prefill?.description ?? '');
  const [notes, setNotes] = React.useState(prefill?.notes ?? '');
  const [estimate, setEstimate] = React.useState<string>(prefill?.estimated_hours != null ? String(prefill.estimated_hours) : '');
  const [showMore, setShowMore] = React.useState(false);
  const [keepOpen, setKeepOpen] = React.useState(false);
  const [templateId, setTemplateId] = React.useState<string | null>(prefill?.template_id ?? null);
  const [submitting, setSubmitting] = React.useState<'draft' | 'assigned' | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const category = lookups.categories.find((c) => c.id === categoryId) ?? null;
  const client = lookups.clients.find((c) => c.id === clientId) ?? null;
  const people = lookups.people;

  React.useEffect(() => { titleRef.current?.focus(); }, []);

  const clientOptions: ComboOption[] = React.useMemo(() => {
    const recent = lookups.recentClientIds
      .map((id) => lookups.clients.find((c) => c.id === id))
      .filter(Boolean)
      .map((c) => ({ value: c!.id, label: c!.name, group: 'Recent' }));
    const rest = lookups.clients.filter((c) => !lookups.recentClientIds.includes(c.id)).map((c) => ({ value: c.id, label: c.name, group: recent.length ? 'All clients' : undefined }));
    return [...recent, ...rest];
  }, [lookups]);

  const peopleOptions: ComboOption[] = React.useMemo(() => people.map((p) => ({
    value: p.id, label: p.full_name, hint: p.job_title ?? undefined,
    icon: <Avatar name={p.full_name} src={p.avatar_url} size={20} className="ring-0" />,
  })), [people]);

  function applyTemplate(id: string) {
    const t = lookups.templates.find((x) => x.id === id);
    if (!t) return;
    setTemplateId(t.id);
    setTitle(t.title);
    setCategoryId(t.category_id);
    setPriority(t.priority);
    if (t.client_id) setClientId(t.client_id);
    if (t.instructions) setInstructions(t.instructions);
    setCustomFields({ ...(t.custom_fields ?? {}) });
    if (t.default_due_days != null && !deadline) {
      setDeadline(t.default_due_days === 0 ? deadlinePreset('today', tz) : t.default_due_days === 1 ? deadlinePreset('tomorrow', tz) : t.default_due_days === 3 ? deadlinePreset('3days', tz) : isoToZonedInput(new Date(Date.now() + t.default_due_days * 86400e3).toISOString(), tz));
    }
    titleRef.current?.focus();
  }

  function validate(mode: 'draft' | 'assigned') {
    const e: Record<string, string> = {};
    if (!title.trim()) e.title = 'Task title is required';
    if (!categoryId) e.category = 'Choose a category';
    if (mode === 'assigned') {
      if (!primary) e.assignee = 'Choose who will do this';
      if (!deadline) e.deadline = 'Set a deadline';
    }
    if (refLink && !/^https?:\/\/\S+$/i.test(refLink.trim())) e.refLink = 'Links must start with https://';
    if (!cleanLinkList(projectLinks).every(looksLikeUrl)) e.projectLinks = 'Check the link — it should look like https://drive.google.com/…';
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  function resetForNext() {
    // keep client, assignee, category & deadline so the next task to the same person is one title away
    setTitle('');
    setInstructions('');
    setRefLink('');
    setProjectLinks(['']);
    setFiles([]);
    setDescription('');
    setNotes('');
    setCustomFields({});
    setTemplateId(null);
    setErrors({});
    requestAnimationFrame(() => titleRef.current?.focus());
  }

  async function submit(mode: 'draft' | 'assigned') {
    if (submitting) return;
    if (!validate(mode)) return;
    setSubmitting(mode);
    const input: TaskInput = {
      title: title.trim(),
      category_id: categoryId!,
      client_id: clientId,
      priority,
      deadline: deadline ? zonedInputToIso(deadline, tz) : null,
      instructions: instructions.trim() || null,
      description: description.trim() || null,
      notes: notes.trim() || null,
      custom_fields: Object.fromEntries(Object.entries(customFields).filter(([, v]) => v !== '' && v !== null && v !== undefined)),
      estimated_hours: estimate ? Number(estimate) : null,
      primary_assignee_id: primary,
      assignee_ids: [primary, ...collaborators].filter(Boolean) as string[],
      status: mode,
      template_id: templateId,
      duplicated_from: prefill?.duplicated_from ?? null,
      reference_links: refLink.trim() ? [{ url: refLink.trim(), name: linkProvider(refLink.trim()) }] : [],
      project_links: cleanLinkList(projectLinks).map((url) => ({ url, name: linkProvider(url) })),
    };
    const res = await createTaskAction(input);
    if (!res.ok) {
      setSubmitting(null);
      toast.error(res.error);
      return;
    }
    const taskId = res.data!.id;
    if (files.length) {
      const t = toast.loading(`Uploading ${files.length} reference file${files.length > 1 ? 's' : ''}…`);
      try {
        const uploaded = [];
        for (const f of files) uploaded.push(await uploadTaskFile(taskId, 'reference', f, maxUploadMb));
        const r = await addAttachmentsAction({ task_id: taskId, section: 'reference', items: uploaded });
        if (!r.ok) throw new Error(r.error);
        toast.success('Reference files uploaded', { id: t });
      } catch (err) {
        toast.error(`Task saved, but a file failed to upload: ${(err as Error).message}`, { id: t, duration: 8000 });
      }
    }
    const person = people.find((p) => p.id === primary);
    const who = person?.full_name;
    const wa = mode === 'assigned' && person
      ? taskWhatsappLink(person.phone, {
          recipientName: person.full_name, taskNumber: res.data!.task_number, title: title.trim(), clientName: client?.name,
          deadline: input.deadline, priority, taskId, tz, links: refLink.trim() ? [refLink.trim()] : [], files: cleanLinkList(projectLinks),
        })
      : null;
    const groupLink = mode === 'assigned'
      ? whatsappShareLink(groupTasksWhatsappMessage({ tz, tasks: [{
          assigneeName: who, taskNumber: res.data!.task_number, title: title.trim(), clientName: client?.name,
          deadline: input.deadline, priority, taskId, links: refLink.trim() ? [refLink.trim()] : [], files: cleanLinkList(projectLinks),
        }] }))
      : null;
    const hint = mode === 'assigned' && person && !wa ? `Add ${person.full_name.split(' ')[0]}'s WhatsApp number in Settings → Users & teams to message them in one tap.` : null;
    toast.success(mode === 'draft' ? `Draft #${res.data!.task_number} saved` : `Task #${res.data!.task_number} assigned${who ? ` to ${who}` : ''}`, {
      description: groupLink || hint ? (
        <span className="block space-y-1">
          {hint && <span className="block">{hint}</span>}
          {groupLink && (
            <a href={groupLink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-emerald-700 underline-offset-2 hover:underline">
              <Users className="h-3.5 w-3.5" /> Post to team group
            </a>
          )}
        </span>
      ) : undefined,
      action: wa
        ? { label: 'Send on WhatsApp', onClick: () => window.open(wa, '_blank', 'noopener,noreferrer') }
        : { label: 'View', onClick: () => router.push(`/tasks/${taskId}`) },
      cancel: wa ? { label: 'View', onClick: () => router.push(`/tasks/${taskId}`) } : undefined,
      duration: wa || groupLink ? 12000 : undefined,
    });
    setSubmitting(null);
    if (keepOpen) resetForNext();
    else onDone?.();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      submit(canAssign ? 'assigned' : 'draft');
    }
  }

  const footer = (
    <div className={cn('flex flex-wrap items-center gap-2', variant === 'dialog' ? 'border-t border-border bg-slate-50/70 px-5 py-3' : 'pt-2')}>
      <Checkbox label="Create another" checked={keepOpen} onChange={(e) => setKeepOpen(e.target.checked)} />
      <span className="hidden text-xs text-slate-400 sm:inline">· <Kbd>Ctrl</Kbd> + <Kbd>Enter</Kbd> to {canAssign ? 'assign' : 'save'}</span>
      <div className="ml-auto flex gap-2">
        <Button variant="outline" onClick={() => submit('draft')} loading={submitting === 'draft'} disabled={!!submitting}>Save as draft</Button>
        {canAssign && (
          <Button onClick={() => submit('assigned')} loading={submitting === 'assigned'} disabled={!!submitting}>
            <Zap className="h-4 w-4" /> Assign task
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); submit(canAssign ? 'assigned' : 'draft'); }}
      onKeyDown={onKeyDown}
      className={cn('flex min-h-0 flex-col', variant === 'dialog' && 'flex-1')}
    >
      <div className={cn('space-y-4', variant === 'dialog' && 'flex-1 overflow-y-auto px-5 py-4')}>
        {lookups.templates.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1 text-xs font-medium text-slate-500"><Sparkles className="h-3.5 w-3.5" />Templates</span>
            {lookups.templates.slice(0, 8).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => applyTemplate(t.id)}
                className={cn('rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                  templateId === t.id ? 'border-navy-900 bg-navy-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-navy-300 hover:bg-navy-50')}
              >
                {t.name}
              </button>
            ))}
          </div>
        )}

        <Field label="Task title" required error={errors.title} htmlFor="qa-title">
          <Input
            id="qa-title"
            ref={titleRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Instagram Reel — new property launch"
            className={cn('h-10 text-[15px]', errors.title && 'border-red-400')}
            maxLength={200}
          />
        </Field>

        <Field label="Category" required error={errors.category}>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Task category">
            {lookups.categories.map((c) => (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={categoryId === c.id}
                onClick={() => { setCategoryId(c.id); if (categoryId !== c.id) setCustomFields({}); }}
                className={cn('inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] font-medium transition-colors',
                  categoryId === c.id ? 'border-navy-900 bg-navy-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50')}
              >
                <CategoryIcon icon={c.icon} color={categoryId === c.id ? '#fff' : c.color} className="h-3.5 w-3.5" />
                {c.name}
              </button>
            ))}
          </div>
        </Field>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Client" htmlFor="qa-client">
            <Combobox id="qa-client" options={clientOptions} value={clientId} onChange={setClientId} placeholder="Select client" searchPlaceholder="Search clients…" allowClear emptyText="No client found" />
            {client && (
              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                {client.contact_person && <span>Contact: {client.contact_person}</span>}
                {client.account_manager_id && <span>AM: {people.find((p) => p.id === client.account_manager_id)?.full_name ?? '—'}</span>}
                {client.brand_guidelines_url && <a className="inline-flex items-center gap-1 text-navy-700 hover:underline" href={client.brand_guidelines_url} target="_blank" rel="noreferrer">Brand guide <ExternalLink className="h-3 w-3" /></a>}
                {client.reference_folder_url && <a className="inline-flex items-center gap-1 text-navy-700 hover:underline" href={client.reference_folder_url} target="_blank" rel="noreferrer"><FolderOpen className="h-3 w-3" /> Folder</a>}
              </div>
            )}
          </Field>
          <Field label="Assign to" required={canAssign} error={errors.assignee} htmlFor="qa-assignee">
            <Combobox id="qa-assignee" options={peopleOptions} value={primary} onChange={(v) => { setPrimary(v); setCollaborators((c) => c.filter((x) => x !== v)); }} placeholder="Select employee" searchPlaceholder="Search team…" invalid={!!errors.assignee} />
            {!showCollab ? (
              <button type="button" onClick={() => setShowCollab(true)} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-navy-700 hover:underline">
                <UserPlus className="h-3.5 w-3.5" /> Add collaborators
              </button>
            ) : (
              <div className="mt-2">
                <MultiCombobox options={peopleOptions.filter((o) => o.value !== primary)} values={collaborators} onChange={setCollaborators} placeholder="Collaborators (optional)" />
              </div>
            )}
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Deadline" required={canAssign} error={errors.deadline} hint={`Times are in ${tz}`} htmlFor="qa-deadline">
            <div className="mb-1.5 flex flex-wrap gap-1">
              {DEADLINE_CHIPS.map((c) => {
                const v = deadlinePreset(c.key, tz);
                return (
                  <button key={c.key} type="button" onClick={() => setDeadline(v)}
                    className={cn('rounded-md border px-2 py-0.5 text-xs font-medium', deadline === v ? 'border-navy-900 bg-navy-50 text-navy-900' : 'border-slate-200 text-slate-600 hover:bg-slate-50')}>
                    {c.label}
                  </button>
                );
              })}
            </div>
            <Input id="qa-deadline" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={cn(errors.deadline && 'border-red-400')} />
          </Field>
          <Field label="Priority">
            <div className="grid grid-cols-4 gap-1 rounded-lg bg-slate-100 p-1" role="radiogroup" aria-label="Priority">
              {PRIORITIES.map((p) => (
                <button key={p} type="button" role="radio" aria-checked={priority === p} onClick={() => setPriority(p)}
                  className={cn('inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-colors',
                    priority === p ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800')}>
                  <span className={cn('h-1.5 w-1.5 rounded-full', PRIORITY_META[p].dot)} />
                  {PRIORITY_META[p].label}
                </button>
              ))}
            </div>
          </Field>
        </div>

        <Field label="Short instructions" hint="Optional" htmlFor="qa-instructions">
          <Textarea id="qa-instructions" rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="What should be done? Hook, style, must-haves…" />
        </Field>

        <Field label="Project files" hint="Optional — Drive / Dropbox folder of the photos and videos to work from" error={errors.projectLinks}>
          <LinkListInput value={projectLinks} onChange={setProjectLinks} placeholder="https://drive.google.com/drive/folders/…" label="Project files link" icon={<FolderOpen className="h-4 w-4" />} />
        </Field>

        <Field label="Reference" hint="Optional — an example or inspiration link (Instagram, YouTube…) and/or files" error={errors.refLink}>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Link2 className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input value={refLink} onChange={(e) => setRefLink(e.target.value)} placeholder="https://www.instagram.com/p/…" className="pl-8" type="url" />
            </div>
            <Button variant="outline" onClick={() => fileRef.current?.click()}><Paperclip className="h-4 w-4" /> Files</Button>
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => { setFiles((f) => [...f, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} />
          </div>
          {files.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {files.map((f, i) => (
                <span key={`${f.name}-${i}`} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-700">
                  {f.name}
                  <button type="button" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`}><X className="h-3 w-3" /></button>
                </span>
              ))}
            </div>
          )}
        </Field>

        <div className="rounded-xl border border-slate-200">
          <button type="button" onClick={() => setShowMore((s) => !s)} className="flex w-full items-center justify-between px-3.5 py-2.5 text-sm font-medium text-slate-700">
            <span>More details {category && category.field_schema.length > 0 && <span className="font-normal text-slate-500">· {category.name} fields</span>}</span>
            <ChevronDown className={cn('h-4 w-4 transition-transform', showMore && 'rotate-180')} />
          </button>
          {showMore && (
            <div className="space-y-4 border-t border-slate-200 px-3.5 py-3.5">
              {category && <CustomFieldsEditor schema={category.field_schema} values={customFields} onChange={setCustomFields} />}
              <Field label="Description" hint="Optional">
                <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_160px]">
                <Field label="Additional notes" hint="Optional">
                  <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
                </Field>
                <Field label="Estimated hours" hint={category ? `Default ${category.estimated_hours}h` : undefined}>
                  <Input type="number" min={0} step={0.5} value={estimate} onChange={(e) => setEstimate(e.target.value)} />
                </Field>
              </div>
            </div>
          )}
        </div>
      </div>
      {footer}
    </form>
  );
}
