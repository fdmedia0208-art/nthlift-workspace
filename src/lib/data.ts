import 'server-only';
import { cache } from 'react';
import { createClient } from './supabase/server';
import type {
  ActivityEntry, Attachment, Category, Client, Comment, PerformanceRow, PersonLite, Submission, TaskListItem,
  TaskStats, TaskStatus, Template,
} from './types';
import { DONE_STATUSES, OPEN_STATUSES, PAGE_SIZE, REVIEW_STATUSES, STATUS_GROUPS } from './constants';

export const PERSON = 'id, full_name, avatar_url';
export const TASK_LIST_SELECT = `id, task_number, title, status, priority, deadline, created_at, revision_count, assigned_at, completed_at,
  client:clients(id, name, logo_url),
  category:task_categories(id, name, color, icon, slug),
  assignees:task_assignees(is_primary, profile:profiles!task_assignees_profile_id_fkey(${PERSON})),
  assigner:profiles!tasks_assigned_by_fkey(${PERSON})`;

export interface TaskFilters {
  q?: string;
  status?: string;           // a TaskStatus or: open | overdue | review | done | today | upcoming | active
  priority?: string;
  client?: string;
  category?: string;
  assignee?: string;
  /** Assigned By (profile id) */
  assignedBy?: string;
  /** assignment date range [from, to) (ISO) */
  assignedFrom?: string | null;
  assignedTo?: string | null;
  from?: string | null;      // deadline >= (ISO)
  to?: string | null;        // deadline <  (ISO)
  sort?: 'deadline' | 'created' | 'priority' | 'assigned';
  page?: number;
  pageSize?: number;
  includeDrafts?: boolean;
  todayRange?: { from: string | null; to: string | null };
}

export async function listTasks(f: TaskFilters): Promise<{ rows: TaskListItem[]; count: number }> {
  const supabase = await createClient();
  const select = f.assignee ? `${TASK_LIST_SELECT}, filter_assignee:task_assignees!inner(profile_id)` : TASK_LIST_SELECT;
  let q = supabase.from('tasks').select(select, { count: 'exact' });

  if (f.assignee) q = q.eq('filter_assignee.profile_id', f.assignee);
  if (f.assignedBy) q = q.eq('assigned_by', f.assignedBy);
  if (f.assignedFrom) q = q.gte('assigned_at', f.assignedFrom);
  if (f.assignedTo) q = q.lt('assigned_at', f.assignedTo);
  if (f.client) q = q.eq('client_id', f.client);
  if (f.category) q = q.eq('category_id', f.category);
  if (f.priority) q = q.eq('priority', f.priority);
  if (f.from) q = q.gte('deadline', f.from);
  if (f.to) q = q.lt('deadline', f.to);

  const nowIso = new Date().toISOString();
  const inList = (s: TaskStatus[]) => `(${s.join(',')})`;
  switch (f.status) {
    case undefined: case '': case 'all':
      if (!f.includeDrafts) q = q.neq('status', 'draft');
      break;
    case 'active': case 'open': q = q.in('status', OPEN_STATUSES); break;
    case 'overdue': q = q.in('status', OPEN_STATUSES).lt('deadline', nowIso); break;
    case 'review': q = q.in('status', REVIEW_STATUSES); break;
    case 'done': case 'completed_group': q = q.in('status', DONE_STATUSES); break;
    case 'pending': q = q.in('status', STATUS_GROUPS.pending.statuses); break;
    case 'progress': q = q.in('status', STATUS_GROUPS.progress.statuses); break;
    case 'today':
      q = q.not('status', 'in', inList(['draft', ...DONE_STATUSES]));
      if (f.todayRange?.from) q = q.gte('deadline', f.todayRange.from);
      if (f.todayRange?.to) q = q.lt('deadline', f.todayRange.to);
      break;
    case 'upcoming': q = q.in('status', OPEN_STATUSES).gte('deadline', nowIso); break;
    default: q = q.eq('status', f.status);
  }

  if (f.q?.trim()) {
    const term = f.q.trim().replace(/[%,()]/g, ' ');
    const num = Number(term.replace(/^#/, ''));
    q = Number.isInteger(num) && num > 0 ? q.or(`task_number.eq.${num},title.ilike.%${term}%`) : q.ilike('title', `%${term}%`);
  }

  if (f.sort === 'created') q = q.order('created_at', { ascending: false });
  else if (f.sort === 'assigned') q = q.order('assigned_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false });
  else if (f.sort === 'priority') q = q.order('priority', { ascending: false }).order('deadline', { ascending: true, nullsFirst: false });
  else q = q.order('deadline', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false });

  const size = f.pageSize ?? PAGE_SIZE;
  const page = Math.max(1, f.page ?? 1);
  q = q.range((page - 1) * size, page * size - 1);

  const { data, count, error } = await q;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as TaskListItem[];
  return { rows: await withReferenceLinks(rows), count: count ?? 0 };
}

/** Adds each task's reference links (from Quick / Bulk assign) so lists can show them. */
export async function withReferenceLinks(rows: TaskListItem[]): Promise<TaskListItem[]> {
  if (!rows.length) return rows;
  const supabase = await createClient();
  const { data } = await supabase.from('task_attachments')
    .select('task_id, section, file_name, external_url')
    .in('task_id', rows.map((r) => r.id))
    .in('section', ['reference', 'project']).eq('kind', 'link')
    .order('created_at');
  const refs = new Map<string, { url: string; name: string }[]>();
  const proj = new Map<string, { url: string; name: string }[]>();
  for (const a of (data ?? []) as { task_id: string; section: string; file_name: string; external_url: string | null }[]) {
    if (!a.external_url) continue;
    const map = a.section === 'project' ? proj : refs;
    const list = map.get(a.task_id) ?? [];
    list.push({ url: a.external_url, name: a.file_name });
    map.set(a.task_id, list);
  }
  return rows.map((r) => ({ ...r, reference_links: refs.get(r.id) ?? [], project_links: proj.get(r.id) ?? [] }));
}

export async function getStats(from: string | null, to: string | null, mine = false): Promise<TaskStats> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('task_stats', { p_from: from, p_to: to, p_mine: mine });
  if (error) throw new Error(error.message);
  const r = (Array.isArray(data) ? data[0] : data) ?? {};
  const n = (k: string) => Number((r as Record<string, unknown>)[k] ?? 0);
  return {
    total: n('total'), drafts: n('drafts'), new_tasks: n('new_tasks'), in_progress: n('in_progress'),
    pending_review: n('pending_review'), revision_required: n('revision_required'), completed: n('completed'),
    overdue: n('overdue'), due_today: n('due_today'), assigned_today: n('assigned_today'),
  };
}

export async function getPerformance(args: { from?: string | null; to?: string | null; category?: string | null; client?: string | null; profile?: string | null }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('employee_performance', {
    p_from: args.from ?? null, p_to: args.to ?? null, p_category: args.category || null,
    p_client: args.client || null, p_profile: args.profile || null,
  });
  if (error) throw new Error(error.message);
  return ((data ?? []) as PerformanceRow[]).map((r) => ({
    ...r,
    total_assigned: Number(r.total_assigned), completed: Number(r.completed), pending: Number(r.pending),
    overdue: Number(r.overdue), in_revision: Number(r.in_revision), revision_rounds: Number(r.revision_rounds),
    avg_completion_hours: r.avg_completion_hours === null ? null : Number(r.avg_completion_hours),
    on_time_pct: r.on_time_pct === null ? null : Number(r.on_time_pct),
    weighted_output: Number(r.weighted_output), open_hours: Number(r.open_hours), capacity_hours: Number(r.capacity_hours),
  }));
}

/** Everything Quick Assign needs, loaded once per request. */
export const getLookups = cache(async (userId: string) => {
  const supabase = await createClient();
  const [cats, clients, people, templates, recent] = await Promise.all([
    supabase.from('task_categories').select('*').eq('is_active', true).order('sort_order'),
    supabase.from('clients').select('id, name, logo_url, account_manager_id, brand_guidelines_url, reference_folder_url, contact_person')
      .eq('is_active', true).order('name'),
    supabase.from('profiles').select('id, full_name, avatar_url, job_title, role_id, phone').eq('is_active', true).order('full_name'),
    supabase.from('task_templates').select('*').order('name'),
    supabase.from('tasks').select('client_id').eq('created_by', userId).not('client_id', 'is', null)
      .order('created_at', { ascending: false }).limit(40),
  ]);
  const recentClientIds: string[] = [];
  for (const r of (recent.data ?? []) as { client_id: string }[]) {
    if (!recentClientIds.includes(r.client_id)) recentClientIds.push(r.client_id);
    if (recentClientIds.length >= 5) break;
  }
  return {
    categories: (cats.data ?? []) as Category[],
    clients: (clients.data ?? []) as (Pick<Client, 'id' | 'name' | 'logo_url' | 'account_manager_id' | 'brand_guidelines_url' | 'reference_folder_url' | 'contact_person'>)[],
    people: (people.data ?? []) as (PersonLite & { job_title: string | null; role_id: string; phone: string | null })[],
    templates: (templates.data ?? []) as Template[],
    recentClientIds,
  };
});
export type Lookups = Awaited<ReturnType<typeof getLookups>>;

export async function getTaskDetail(id: string) {
  const supabase = await createClient();
  const { data: task, error } = await supabase
    .from('tasks')
    .select(`*,
      client:clients(id, name, logo_url, brand_guidelines_url, reference_folder_url, contact_person),
      category:task_categories(id, name, color, icon, slug, field_schema, estimated_hours),
      assignees:task_assignees(is_primary, assigned_at, handed_by:profiles!task_assignees_assigned_by_fkey(${PERSON}), profile:profiles!task_assignees_profile_id_fkey(${PERSON}, job_title, phone)),
      assigner:profiles!tasks_assigned_by_fkey(${PERSON}),
      creator:profiles!tasks_created_by_fkey(${PERSON})`)
    .eq('id', id)
    .maybeSingle();
  if (error || !task) return null;

  const [att, subs, comments, activity, revisions] = await Promise.all([
    supabase.from('task_attachments').select(`*, uploader:profiles!task_attachments_uploaded_by_fkey(${PERSON})`).eq('task_id', id).order('created_at'),
    supabase.from('task_submissions').select(`*, submitter:profiles!task_submissions_submitted_by_fkey(${PERSON}), reviewer:profiles!task_submissions_reviewed_by_fkey(${PERSON})`)
      .eq('task_id', id).order('version_number', { ascending: false }),
    supabase.from('task_comments').select(`*, author:profiles!task_comments_author_id_fkey(${PERSON})`).eq('task_id', id).order('created_at'),
    supabase.from('activity_logs').select(`*, actor:profiles!activity_logs_actor_id_fkey(${PERSON})`).eq('task_id', id).order('created_at', { ascending: false }).limit(200),
    supabase.from('task_revisions').select('*').eq('task_id', id).order('round_number'),
  ]);

  return {
    task,
    attachments: (att.data ?? []) as Attachment[],
    submissions: (subs.data ?? []) as Submission[],
    comments: (comments.data ?? []) as Comment[],
    activity: (activity.data ?? []) as ActivityEntry[],
    revisions: (revisions.data ?? []) as { id: string; round_number: number; feedback: string; created_at: string; resolved_at: string | null }[],
  };
}
export type TaskDetail = NonNullable<Awaited<ReturnType<typeof getTaskDetail>>>;

export async function getRecentActivity(limit = 12) {
  const supabase = await createClient();
  const { data } = await supabase
    .from('activity_logs')
    .select(`id, action, from_status, to_status, details, created_at, task_id,
      actor:profiles!activity_logs_actor_id_fkey(${PERSON}), task:tasks(id, task_number, title)`)
    .order('created_at', { ascending: false })
    .limit(limit);
  return (data ?? []) as unknown as (ActivityEntry & { task: { id: string; task_number: number; title: string } | null })[];
}

export async function getUnreadCount(userId: string) {
  const supabase = await createClient();
  const { count } = await supabase.from('notifications').select('id', { count: 'exact', head: true })
    .eq('recipient_id', userId).is('read_at', null);
  return count ?? 0;
}
