import Link from 'next/link';
import { KanbanSquare, List } from 'lucide-react';
import { requirePermission } from '@/lib/session';
import { listTasks } from '@/lib/data';
import { periodRange } from '@/lib/dates';
import { PAGE_SIZE } from '@/lib/constants';
import { Card, PageHeader } from '@/components/ui/primitives';
import { KanbanBoard, Pagination, TaskFilters, TaskTable } from '@/components/tasks/task-views';
import { cn } from '@/lib/utils';

export const metadata = { title: 'All Tasks' };

export default async function TasksPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePermission('tasks.view_all', 'tasks.view_team');
  const sp = await searchParams;
  const view = sp.view === 'board' ? 'board' : 'list';
  const page = Number(sp.page ?? 1);
  const filters = {
    q: sp.q, status: sp.status, priority: sp.priority, client: sp.client, category: sp.category, assignee: sp.assignee, assignedBy: sp.by,
    todayRange: periodRange('today', session.tz), includeDrafts: view === 'board' || sp.status === 'draft',
  };
  const { rows, count } = view === 'board'
    ? await listTasks({ ...filters, pageSize: 300, sort: 'deadline' })
    : await listTasks({ ...filters, page, sort: (sp.sort as 'deadline' | 'created' | 'priority') ?? 'deadline' });

  const qs = (v: string) => { const p = new URLSearchParams(sp as Record<string, string>); p.set('view', v); p.delete('page'); return `?${p}`; };

  return (
    <div>
      <PageHeader
        title="All Tasks"
        description={`${count} task${count === 1 ? '' : 's'}${view === 'board' ? ' · drag cards between columns to change status' : ''}`}
        actions={
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            {(['list', 'board'] as const).map((v) => (
              <Link key={v} href={qs(v)} className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium', view === v ? 'bg-white shadow-sm' : 'text-slate-600')}>
                {v === 'list' ? <List className="h-4 w-4" /> : <KanbanSquare className="h-4 w-4" />}{v === 'list' ? 'List' : 'Board'}
              </Link>
            ))}
          </div>
        }
      />
      <div className="mb-4"><TaskFilters showSort={view === 'list'} showAssigner /></div>
      {view === 'board' ? (
        <>
          <KanbanBoard tasks={rows} />
          {count > rows.length && <p className="mt-2 text-xs text-slate-500">Showing the first {rows.length} of {count}. Use filters to narrow the board.</p>}
        </>
      ) : (
        <Card>
          <TaskTable tasks={rows} />
          <Pagination page={page} pageSize={PAGE_SIZE} total={count} />
        </Card>
      )}
    </div>
  );
}
