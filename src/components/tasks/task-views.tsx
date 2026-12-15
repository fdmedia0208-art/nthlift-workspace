'use client';
import { startNavigationProgress } from '@/components/shell/navigation-progress';
import * as React from 'react';
import Link from 'next/link';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { Building2, ChevronLeft, ChevronRight, FolderOpen, Inbox, Link2, RotateCcw } from 'lucide-react';
import { Avatar, AvatarStack, Button, EmptyState, Input, Select } from '@/components/ui/primitives';
import { CategoryBadge, DeadlineBadge, PriorityBadge, StatusBadge } from '@/components/task-badges';
import { useApp } from '@/components/shell/app-context';
import { RevisionDialog, StatusMenu, TaskQuickActions, allowedTransitions, useTaskPermissions, type TaskRef } from './task-actions';
import { changeStatusAction } from '@/app/actions/tasks';
import { DeleteTaskButton } from './delete-task-button';
import { PRIORITIES, PRIORITY_META, STATUSES, STATUS_META } from '@/lib/constants';
import type { TaskListItem, TaskStatus } from '@/lib/types';
import { cn, linkProvider } from '@/lib/utils';
import { fmt } from '@/lib/dates';

export function toRef(t: TaskListItem): TaskRef {
  return {
    id: t.id, task_number: t.task_number, title: t.title, status: t.status, revision_count: t.revision_count,
    assigneeIds: t.assignees.map((a) => a.profile?.id).filter(Boolean) as string[],
  };
}

function people(t: TaskListItem) {
  return [...t.assignees].sort((a, b) => Number(b.is_primary) - Number(a.is_primary)).map((a) => a.profile).filter(Boolean) as { id: string; full_name: string; avatar_url: string | null }[];
}

/** Opens the task's reference link straight from the list. */
export function ReferenceChip({ task, className }: { task: TaskListItem; className?: string }) {
  const files = task.project_links ?? [];
  const links = task.reference_links ?? [];
  if (!files.length && !links.length) return null;
  return (
    <span className={cn('inline-flex max-w-full flex-wrap items-center gap-1', className)}>
      {files.length > 0 && <LinkChip links={files} tone="files" />}
      {links.length > 0 && <LinkChip links={links} tone="ref" />}
    </span>
  );
}

function LinkChip({ links, tone }: { links: { url: string; name: string }[]; tone: 'files' | 'ref' }) {
  const first = links[0];
  return (
    <a
      href={first.url} target="_blank" rel="noopener noreferrer" draggable={false}
      onClick={(e) => e.stopPropagation()}
      title={`${tone === 'files' ? 'Project files' : 'Reference'}:\n${links.map((l) => l.url).join('\n')}`}
      className={cn('inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium',
        tone === 'files' ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100' : 'bg-navy-50 text-navy-700 hover:bg-navy-100')}
    >
      {tone === 'files' ? <FolderOpen className="h-3 w-3 shrink-0" /> : <Link2 className="h-3 w-3 shrink-0" />}
      <span className="truncate">{tone === 'files' ? 'Files' : linkProvider(first.url)}</span>
      {links.length > 1 && <span className="text-navy-500">+{links.length - 1}</span>}
    </a>
  );
}

/* ------------------------------------------------------------------ card (employee) */
export function TaskCard({ task, showActions = true }: { task: TaskListItem; showActions?: boolean }) {
  const { session } = useApp();
  const tz = session.tz;
  return (
    <div className={cn('card group flex flex-col gap-3 p-4 transition-shadow hover:shadow-md', task.priority === 'urgent' && 'border-l-4 border-l-red-500')}>
      <div className="flex items-start justify-between gap-3">
        <Link href={`/tasks/${task.id}`} className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-mono">#{task.task_number}</span>
            <CategoryBadge category={task.category} />
          </div>
          <h3 className="line-clamp-2 text-[15px] font-semibold text-slate-900 group-hover:text-navy-800">{task.title}</h3>
        </Link>
        <div className="flex shrink-0 items-center gap-1">
          <PriorityBadge priority={task.priority} labels={session.settings.priority_labels} />
          <DeleteTaskButton task={task} className="-mr-1.5" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-600">
        {task.client && <span className="inline-flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5 text-slate-400" />{task.client.name}</span>}
        <DeadlineBadge deadline={task.deadline} status={task.status} tz={tz} />
        <ReferenceChip task={task} />
        {task.revision_count > 0 && <span className="inline-flex items-center gap-1 text-xs text-orange-700"><RotateCcw className="h-3 w-3" /> {task.revision_count} revision{task.revision_count > 1 ? 's' : ''}</span>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          {task.assigner && <><Avatar name={task.assigner.full_name} src={task.assigner.avatar_url} size={20} className="ring-0" /> <span>from {task.assigner.full_name}</span></>}
        </div>
        {showActions ? <TaskQuickActions task={toRef(task)} compact /> : <StatusBadge status={task.status} labels={session.settings.status_labels} />}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ table (managers) */
/** Small "Safna" chip for the Assigned By column. */
function PersonCell({ p }: { p: { full_name: string; avatar_url: string | null } | null }) {
  if (!p) return <span className="text-slate-400">—</span>;
  return (
    <span className="inline-flex max-w-[150px] items-center gap-1.5 text-slate-700">
      <Avatar name={p.full_name} src={p.avatar_url} size={22} className="ring-0" />
      <span className="truncate">{p.full_name}</span>
    </span>
  );
}

/**
 * all      → All Tasks: Assigned by, Assigned to, Created
 * mine     → My Tasks rows: Assigned by (who gave me this)
 * assigned → Assigned Tasks: Assigned by, Assigned to, Assigned on
 */
export function TaskTable({ tasks, emptyText = 'No tasks match these filters.', variant = 'all' }: {
  tasks: TaskListItem[]; emptyText?: string; variant?: 'all' | 'mine' | 'assigned';
}) {
  const { session, can } = useApp();
  const canDelete = can('tasks.delete');
  if (!tasks.length) return <EmptyState icon={<Inbox className="h-5 w-5" />} title={emptyText} />;
  const showClient = variant !== 'assigned';
  const showTo = variant !== 'mine';
  const dateCol = variant === 'all' ? 'Created' : variant === 'assigned' ? 'Assigned on' : null;
  const tz = session.tz;
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs font-medium text-slate-500">
              <th className="px-4 py-2.5 font-medium">Task</th>
              {showClient && <th className="px-3 py-2.5 font-medium">Client</th>}
              <th className="px-3 py-2.5 font-medium">Assigned by</th>
              {showTo && <th className="px-3 py-2.5 font-medium">Assigned to</th>}
              {dateCol && <th className="px-3 py-2.5 font-medium">{dateCol}</th>}
              <th className="px-3 py-2.5 font-medium">Due date</th>
              <th className="px-3 py-2.5 font-medium">Priority</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              {canDelete && <th className="w-12 py-2.5 pr-3"><span className="sr-only">Delete</span></th>}
            </tr>
          </thead>
          <tbody>
            {tasks.map((t) => (
              <tr key={t.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/70">
                <td className="max-w-[360px] px-4 py-2.5">
                  <Link href={`/tasks/${t.id}`} className="block">
                    <div className="truncate font-medium text-slate-900 hover:text-navy-800">{t.title}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500"><span className="font-mono">#{t.task_number}</span><CategoryBadge category={t.category} /></div>
                  </Link>
                  <ReferenceChip task={t} className="mt-1" />
                </td>
                {showClient && <td className="px-3 py-2.5 text-slate-600">{t.client?.name ?? <span className="text-slate-400">—</span>}</td>}
                <td className="px-3 py-2.5"><PersonCell p={t.assigner} /></td>
                {showTo && <td className="px-3 py-2.5">{people(t).length === 1 ? <PersonCell p={people(t)[0]} /> : <AvatarStack people={people(t)} />}</td>}
                {dateCol && (
                  <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">
                    {fmt(variant === 'assigned' ? (t.assigned_at ?? t.created_at) : t.created_at, tz, 'dd MMM yyyy')}
                  </td>
                )}
                <td className="px-3 py-2.5"><DeadlineBadge deadline={t.deadline} status={t.status} tz={session.tz} /></td>
                <td className="px-3 py-2.5"><PriorityBadge priority={t.priority} labels={session.settings.priority_labels} /></td>
                <td className="px-3 py-2.5"><StatusMenu task={toRef(t)} align="end" /></td>
                {canDelete && <td className="w-12 py-2.5 pr-3 text-right"><DeleteTaskButton task={t} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-slate-100 md:hidden">
        {tasks.map((t) => (
          <li key={t.id} className="flex gap-2 px-4 py-3">
            <div className="min-w-0 flex-1">
            <Link href={`/tasks/${t.id}`} className="block">
              <div className="flex items-start justify-between gap-2">
                <span className="font-medium text-slate-900">{t.title}</span>
                <PriorityBadge priority={t.priority} />
              </div>
              <div className="mt-1 text-xs text-slate-500">#{t.task_number} · {t.client?.name ?? 'No client'} · {t.category?.name}</div>
              <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-600">
                <span className="text-slate-400">By</span> <span className="font-medium">{t.assigner?.full_name ?? '—'}</span>
                {showTo && <><span className="text-slate-400">→</span> <span className="font-medium">{people(t).map((p) => p.full_name).join(', ') || '—'}</span></>}
                {dateCol && <span className="text-slate-400">· {dateCol.toLowerCase()} {fmt(variant === 'assigned' ? (t.assigned_at ?? t.created_at) : t.created_at, tz, 'dd MMM')}</span>}
              </div>
            </Link>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <StatusMenu task={toRef(t)} />
              <DeadlineBadge deadline={t.deadline} status={t.status} tz={session.tz} />
              <ReferenceChip task={t} />
              {!showTo && <AvatarStack people={people(t)} size={22} />}
            </div>
            </div>
            {canDelete && <DeleteTaskButton task={t} className="-mr-1.5" />}
          </li>
        ))}
      </ul>
    </>
  );
}

/* ------------------------------------------------------------------ kanban */
const BOARD_COLUMNS: TaskStatus[] = ['draft', 'assigned', 'acknowledged', 'in_progress', 'internal_review', 'revision_required', 'resubmitted', 'approved', 'completed'];

export function KanbanBoard({ tasks }: { tasks: TaskListItem[] }) {
  const router = useRouter();
  const { session } = useApp();
  const perms = useTaskPermissions();
  const [dragging, setDragging] = React.useState<TaskListItem | null>(null);
  const [over, setOver] = React.useState<TaskStatus | null>(null);
  const [optimistic, setOptimistic] = React.useState<Record<string, TaskStatus>>({});
  const [revisionFor, setRevisionFor] = React.useState<string | null>(null);

  React.useEffect(() => setOptimistic({}), [tasks]);

  const statusOf = (t: TaskListItem) => optimistic[t.id] ?? t.status;
  const allowed = dragging ? allowedTransitions(toRef(dragging), perms) : [];

  async function drop(col: TaskStatus) {
    const t = dragging;
    setDragging(null); setOver(null);
    if (!t || statusOf(t) === col) return;
    if (!allowed.includes(col)) {
      toast.error(col === 'internal_review' || col === 'resubmitted' ? 'Open the task and upload work to submit it for review.' : `You can’t move this task to ${STATUS_META[col].label}.`);
      return;
    }
    if (col === 'revision_required') { setRevisionFor(t.id); return; }
    setOptimistic((o) => ({ ...o, [t.id]: col }));
    const r = await changeStatusAction(t.id, col);
    if (!r.ok) { toast.error(r.error); setOptimistic((o) => { const n = { ...o }; delete n[t.id]; return n; }); }
    }

  return (
    <>
      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-4 scroll-thin sm:mx-0 sm:px-0">
        {BOARD_COLUMNS.map((col) => {
          const items = tasks.filter((t) => statusOf(t) === col);
          const canDrop = !!dragging && allowed.includes(col);
          return (
            <div
              key={col}
              onDragOver={(e) => { if (dragging) { e.preventDefault(); setOver(col); } }}
              onDragLeave={() => setOver((o) => (o === col ? null : o))}
              onDrop={(e) => { e.preventDefault(); drop(col); }}
              className={cn('flex w-[272px] shrink-0 flex-col rounded-xl bg-slate-100/80 transition-colors',
                over === col && (canDrop ? 'bg-navy-50 ring-2 ring-navy-300' : 'bg-red-50 ring-2 ring-red-200'),
                dragging && !canDrop && col !== statusOf(dragging) && 'opacity-60')}
            >
              <div className="flex items-center justify-between px-3 py-2.5">
                <span className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-600 uppercase">
                  <span className={cn('h-2 w-2 rounded-full', STATUS_META[col].dot)} />
                  {session.settings.status_labels[col] || STATUS_META[col].label}
                </span>
                <span className="rounded-full bg-white px-2 text-xs font-medium text-slate-500">{items.length}</span>
              </div>
              <div className="flex min-h-24 flex-col gap-2 px-2 pb-2">
                {items.map((t) => (
                  <div
                    key={t.id}
                    draggable
                    onDragStart={(e) => { setDragging(t); e.dataTransfer.effectAllowed = 'move'; }}
                    onDragEnd={() => { setDragging(null); setOver(null); }}
                    className={cn('cursor-grab rounded-lg border border-slate-200 bg-white p-3 shadow-xs active:cursor-grabbing', t.priority === 'urgent' && 'border-l-4 border-l-red-500')}
                  >
                    <div className="flex items-start gap-1">
                      <Link href={`/tasks/${t.id}`} className="line-clamp-2 min-w-0 flex-1 text-sm font-medium text-slate-900 hover:text-navy-800" draggable={false}>{t.title}</Link>
                      <DeleteTaskButton task={t} size="sm" className="-mt-0.5 -mr-1" />
                    </div>
                    <div className="mt-1 truncate text-xs text-slate-500">#{t.task_number} · {t.client?.name ?? 'No client'}</div>
                    <ReferenceChip task={t} className="mt-1.5" />
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <DeadlineBadge deadline={t.deadline} status={statusOf(t)} tz={session.tz} />
                      <AvatarStack people={people(t)} size={22} max={2} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {revisionFor && <RevisionDialog open onOpenChange={(o) => !o && setRevisionFor(null)} taskId={revisionFor} onDone={() => setRevisionFor(null)} />}
    </>
  );
}

/* ------------------------------------------------------------------ filters + pagination (URL-driven) */
export function useQueryUpdater() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return React.useCallback((patch: Record<string, string | null | undefined>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === undefined || v === '') next.delete(k);
      else next.set(k, v);
    }
    if (!('page' in patch)) next.delete('page');
    startNavigationProgress();
    router.push(`${pathname}?${next.toString()}`, { scroll: false });
  }, [router, pathname, params]);
}

export function TaskFilters({ showAssignee = true, showAssigner = false, showStatus = true, showSort = false, statusOptions, options, sortOptions }: {
  showAssignee?: boolean; showAssigner?: boolean; showStatus?: boolean; showSort?: boolean;
  sortOptions?: { value: string; label: string }[];
  statusOptions?: { value: string; label: string }[];
  /** Client / category choices when the shared lookups aren't loaded (e.g. employees) */
  options?: { clients: { id: string; name: string }[]; categories: { id: string; name: string }[] };
}) {
  const params = useSearchParams();
  const update = useQueryUpdater();
  const { lookups, session } = useApp();
  const [q, setQ] = React.useState(params.get('q') ?? '');
  React.useEffect(() => { setQ(params.get('q') ?? ''); }, [params]);
  React.useEffect(() => {
    const t = setTimeout(() => { if ((params.get('q') ?? '') !== q) update({ q }); }, 350);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const statuses = statusOptions ?? [
    { value: '', label: 'All statuses' },
    { value: 'open', label: 'Open' },
    { value: 'overdue', label: 'Overdue' },
    { value: 'review', label: 'Pending review' },
    { value: 'done', label: 'Approved / completed' },
    ...STATUSES.map((s) => ({ value: s, label: session.settings.status_labels[s] || STATUS_META[s].label })),
  ];
  const clients = options?.clients ?? lookups?.clients ?? [];
  const categories = options?.categories ?? lookups?.categories ?? [];
  const active = ['q', 'status', 'priority', 'client', 'category', 'assignee', 'by', 'sort'].some((k) => params.get(k));

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title or #number" className="w-full sm:w-56" type="search" />
      {showStatus && (
        <Select value={params.get('status') ?? ''} onChange={(e) => update({ status: e.target.value })} className="w-auto">
          {statuses.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </Select>
      )}
      <Select value={params.get('priority') ?? ''} onChange={(e) => update({ priority: e.target.value })} className="w-auto">
        <option value="">Any priority</option>
        {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_META[p].label}</option>)}
      </Select>
      {clients.length > 0 && (
        <Select value={params.get('client') ?? ''} onChange={(e) => update({ client: e.target.value })} className="w-auto max-w-44">
          <option value="">All clients</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      )}
      {categories.length > 0 && (
        <Select value={params.get('category') ?? ''} onChange={(e) => update({ category: e.target.value })} className="w-auto max-w-44">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      )}
      {lookups && (
        <>
          {showAssigner && (
            <Select value={params.get('by') ?? ''} onChange={(e) => update({ by: e.target.value })} className="w-auto max-w-48" aria-label="Assigned by">
              <option value="">Assigned by: anyone</option>
              {lookups.people.map((p) => <option key={p.id} value={p.id}>By {p.full_name}</option>)}
            </Select>
          )}
          {showAssignee && (
            <Select value={params.get('assignee') ?? ''} onChange={(e) => update({ assignee: e.target.value })} className="w-auto max-w-48" aria-label="Assigned to">
              <option value="">Assigned to: anyone</option>
              {lookups.people.map((p) => <option key={p.id} value={p.id}>To {p.full_name}</option>)}
            </Select>
          )}
        </>
      )}
      {showSort && (
        <Select value={params.get('sort') ?? ''} onChange={(e) => update({ sort: e.target.value })} className="w-auto" aria-label="Sort">
          {(sortOptions ?? [
            { value: '', label: 'Sort: deadline (soonest)' },
            { value: 'priority', label: 'Sort: priority (highest)' },
            { value: 'created', label: 'Sort: newest first' },
          ]).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      )}
      {active && (
        <Button variant="ghost" size="sm" onClick={() => update({ q: null, status: null, priority: null, client: null, category: null, assignee: null, by: null, sort: null })}>Clear</Button>
      )}
    </div>
  );
}

export function Pagination({ page, pageSize, total }: { page: number; pageSize: number; total: number }) {
  const update = useQueryUpdater();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return <div className="px-4 py-3 text-xs text-slate-500">{total} task{total === 1 ? '' : 's'}</div>;
  return (
    <div className="flex items-center justify-between border-t border-border px-4 py-3 text-sm">
      <span className="text-xs text-slate-500">{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}</span>
      <div className="flex gap-1">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}><ChevronLeft className="h-4 w-4" /> Prev</Button>
        <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => update({ page: String(page + 1) })}>Next <ChevronRight className="h-4 w-4" /></Button>
      </div>
    </div>
  );
}

/** Cards / Rows switch; remembers the choice in a cookie for next time. */
export function ViewToggle({ value, cookie, items }: { value: string; cookie: string; items: { value: string; label: string; icon: React.ReactNode }[] }) {
  const update = useQueryUpdater();
  return (
    <div className="inline-flex rounded-lg bg-slate-100 p-1" role="group" aria-label="Layout">
      {items.map((i) => (
        <button
          key={i.value} type="button" aria-pressed={value === i.value}
          onClick={() => { document.cookie = `${cookie}=${i.value}; path=/; max-age=31536000; samesite=lax`; update({ view: i.value }); }}
          className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium', value === i.value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}
        >
          {i.icon}{i.label}
        </button>
      ))}
    </div>
  );
}

export function SegmentedLinks({ items, value, param }: { items: { value: string; label: string; count?: number }[]; value: string; param: string }) {
  const update = useQueryUpdater();
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
      {items.map((i) => (
        <button key={i.value} type="button" onClick={() => update({ [param]: i.value || null })}
          className={cn('rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors', value === i.value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>
          {i.label}{i.count !== undefined && <span className="ml-1.5 text-xs text-slate-400">{i.count}</span>}
        </button>
      ))}
    </div>
  );
}
