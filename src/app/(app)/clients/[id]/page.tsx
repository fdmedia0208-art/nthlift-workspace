import { notFound } from 'next/navigation';
import { ExternalLink, FolderOpen, Globe, Mail, Phone, User } from 'lucide-react';
import { requirePermission, can } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { listTasks } from '@/lib/data';
import { PAGE_SIZE } from '@/lib/constants';
import { Card, CardHeader, PageHeader } from '@/components/ui/primitives';
import { StatTile } from '@/components/dashboard-bits';
import { Pagination, TaskFilters, TaskTable } from '@/components/tasks/task-views';
import { ClientFormButton } from '../client-form';
import { NewTaskForClient } from './new-task-button';
import type { Client } from '@/lib/types';
import { safeUrl } from '@/lib/utils';

export default async function ClientWorkspace({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePermission('clients.manage', 'tasks.view_all');
  const { id } = await params;
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: client } = await supabase.from('clients').select('*, account_manager:profiles!clients_account_manager_id_fkey(full_name)').eq('id', id).maybeSingle();
  if (!client) notFound();

  const { data: all } = await supabase.from('tasks').select('status, deadline, category:task_categories(slug, name)').eq('client_id', id).neq('status', 'draft');
  const rows = (all ?? []) as unknown as { status: string; deadline: string | null; category: { slug: string; name: string } | null }[];
  const done = (s: string) => s === 'approved' || s === 'completed';
  const now = Date.now();
  const bySlug = (slug: string) => rows.filter((r) => r.category?.slug === slug).length;
  const page = Number(sp.page ?? 1);
  const { rows: tasks, count } = await listTasks({ client: id, q: sp.q, status: sp.status, priority: sp.priority, category: sp.category, assignee: sp.assignee, page, sort: 'created' });
  const c = client as Client & { account_manager: { full_name: string } | null };
  const web = safeUrl(c.website);

  return (
    <div className="space-y-5">
      <PageHeader
        title={<span className="flex items-center gap-3">{c.logo_url && <img src={c.logo_url} alt="" className="h-9 w-9 rounded-lg border border-slate-200 object-contain" />}{c.name}</span>} // eslint-disable-line @next/next/no-img-element
        description={c.description ?? undefined}
        actions={<>{can(session, 'tasks.create') && <NewTaskForClient clientId={c.id} />}{can(session, 'clients.manage') && <ClientFormButton client={c} />}</>}
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Total tasks" value={rows.length} />
        <StatTile label="Completed" value={rows.filter((r) => done(r.status)).length} tone="success" />
        <StatTile label="Pending" value={rows.filter((r) => !done(r.status)).length} tone="info" />
        <StatTile label="Overdue" value={rows.filter((r) => !done(r.status) && r.deadline && new Date(r.deadline).getTime() < now).length} tone="danger" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatTile label="Video editing" value={bySlug('video-editing')} />
        <StatTile label="Carousels" value={bySlug('carousel-design')} />
        <StatTile label="Static graphics" value={bySlug('static-graphic')} />
        <StatTile label="Scripts" value={bySlug('script-writing')} />
        <StatTile label="Creative direction" value={bySlug('creative-direction')} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
        <Card className="min-w-0">
          <CardHeader title="Task history" description="Every task for this client" />
          <div className="border-b border-border px-5 py-3"><TaskFilters /></div>
          <TaskTable tasks={tasks} emptyText="No tasks for this client yet." />
          <Pagination page={page} pageSize={PAGE_SIZE} total={count} />
        </Card>
        <Card>
          <CardHeader title="Client info" />
          <div className="space-y-3 px-5 py-4 text-sm">
            {c.contact_person && <p className="flex items-center gap-2"><User className="h-4 w-4 text-slate-400" />{c.contact_person}</p>}
            {c.email && <p className="flex items-center gap-2"><Mail className="h-4 w-4 text-slate-400" /><a href={`mailto:${c.email}`} className="text-navy-700 hover:underline">{c.email}</a></p>}
            {c.phone && <p className="flex items-center gap-2"><Phone className="h-4 w-4 text-slate-400" />{c.phone}</p>}
            {web && <p className="flex items-center gap-2"><Globe className="h-4 w-4 text-slate-400" /><a href={web} target="_blank" rel="noreferrer" className="truncate text-navy-700 hover:underline">{c.website}</a></p>}
            <p className="text-slate-600">Account manager: <b className="font-medium text-slate-900">{c.account_manager?.full_name ?? '—'}</b></p>
            {c.brand_guidelines_url && <a href={c.brand_guidelines_url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-navy-700 hover:underline"><ExternalLink className="h-4 w-4" />Brand guidelines</a>}
            {c.reference_folder_url && <a href={c.reference_folder_url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-navy-700 hover:underline"><FolderOpen className="h-4 w-4" />Reference folder</a>}
            {c.brand_guidelines && <div><h4 className="mb-1 text-xs font-semibold text-slate-500 uppercase">Brand guidelines</h4><p className="whitespace-pre-wrap text-slate-700">{c.brand_guidelines}</p></div>}
            {c.notes && <div><h4 className="mb-1 text-xs font-semibold text-slate-500 uppercase">Notes</h4><p className="whitespace-pre-wrap text-slate-700">{c.notes}</p></div>}
          </div>
        </Card>
      </div>
    </div>
  );
}
