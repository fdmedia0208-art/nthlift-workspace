import { Send } from 'lucide-react';
import { requirePermission } from '@/lib/session';
import { listTasks } from '@/lib/data';
import { createClient } from '@/lib/supabase/server';
import { periodRange } from '@/lib/dates';
import { OPEN_STATUSES, PAGE_SIZE, STATUS_GROUPS, statusGroup } from '@/lib/constants';
import type { TaskStatus } from '@/lib/types';
import { Card, EmptyState, PageHeader } from '@/components/ui/primitives';
import { StatTile } from '@/components/dashboard-bits';
import { Pagination, TaskFilters, TaskTable } from '@/components/tasks/task-views';

export const metadata = { title: 'Assigned Tasks' };

/** Every task the signed-in person has given to someone — filtered by their own user id. */
export default async function AssignedTasksPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePermission('tasks.create', 'tasks.assign', 'tasks.reassign');
  const sp = await searchParams;
  const page = Number(sp.page ?? 1);
  const supabase = await createClient();

  const [{ rows, count }, summary] = await Promise.all([
    listTasks({
      assignedBy: session.userId, status: sp.status, page, q: sp.q, priority: sp.priority, client: sp.client,
      category: sp.category, assignee: sp.assignee, todayRange: periodRange('today', session.tz),
      sort: (sp.sort as 'deadline' | 'priority' | 'assigned' | undefined) ?? 'assigned',
    }),
    supabase.from('tasks').select('status, deadline').eq('assigned_by', session.userId).neq('status', 'draft').limit(5000),
  ]);

  const all = (summary.data ?? []) as { status: TaskStatus; deadline: string | null }[];
  const by = (g: keyof typeof STATUS_GROUPS) => all.filter((t) => statusGroup(t.status) === g).length;
  const now = Date.now();
  const overdue = all.filter((t) => OPEN_STATUSES.includes(t.status) && t.deadline && new Date(t.deadline).getTime() < now).length;
  const filtered = ['q', 'status', 'priority', 'client', 'category', 'assignee'].some((k) => sp[k]);

  return (
    <div>
      <PageHeader
        title="Assigned Tasks"
        description="Every task you have given to someone, whoever received it. Your name is recorded automatically as Assigned By."
      />
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <StatTile label="Total assigned" value={all.length} href="/assigned" />
        <StatTile label="Pending" value={by('pending')} href="/assigned?status=pending" tone="info" />
        <StatTile label="In progress" value={by('progress')} href="/assigned?status=progress" tone="info" />
        <StatTile label="Under review" value={by('review')} href="/assigned?status=review" tone="warning" />
        <StatTile label="Completed" value={by('completed')} href="/assigned?status=done" tone="success" />
        <StatTile label="Overdue" value={overdue} href="/assigned?status=overdue" tone={overdue ? 'danger' : 'default'} />
      </div>
      <div className="mb-4">
        <TaskFilters
          showSort
          statusOptions={[
            { value: '', label: 'All statuses' },
            { value: 'pending', label: 'Pending' },
            { value: 'progress', label: 'In progress' },
            { value: 'review', label: 'Under review' },
            { value: 'done', label: 'Completed' },
            { value: 'overdue', label: 'Overdue' },
          ]}
          sortOptions={[
            { value: '', label: 'Sort: newest assigned' },
            { value: 'deadline', label: 'Sort: due date (soonest)' },
            { value: 'priority', label: 'Sort: priority (highest)' },
          ]}
        />
      </div>
      <Card>
        {rows.length === 0 ? (
          <EmptyState
            icon={<Send className="h-5 w-5" />}
            title={filtered ? 'No tasks match these filters' : 'You haven’t assigned any tasks yet'}
            description={filtered ? 'Try clearing a filter.' : 'Tasks you give out with Quick Assign or Bulk Assign appear here automatically.'}
          />
        ) : (
          <>
            <TaskTable tasks={rows} variant="assigned" />
            <Pagination page={page} pageSize={PAGE_SIZE} total={count} />
          </>
        )}
      </Card>
    </div>
  );
}
