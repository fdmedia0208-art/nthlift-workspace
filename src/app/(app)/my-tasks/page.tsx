import { cookies } from 'next/headers';
import { LayoutGrid, List, ListTodo } from 'lucide-react';
import { requireSession } from '@/lib/session';
import { listTasks } from '@/lib/data';
import { createClient } from '@/lib/supabase/server';
import { periodRange } from '@/lib/dates';
import { PAGE_SIZE } from '@/lib/constants';
import { Card, EmptyState, PageHeader } from '@/components/ui/primitives';
import { Pagination, SegmentedLinks, TaskCard, TaskFilters, TaskTable, ViewToggle } from '@/components/tasks/task-views';
import { PushPrompt } from '@/components/push-notifications';
import { InstallPrompt } from '@/components/install-app';

export const metadata = { title: 'My Tasks' };

const VIEW_COOKIE = 'nthlift_mytasks_view';

export default async function MyTasksPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requireSession();
  const sp = await searchParams;
  const saved = (await cookies()).get(VIEW_COOKIE)?.value;
  const view = (sp.view ?? saved) === 'rows' ? 'rows' : 'cards';
  const filter = sp.filter ?? '';
  const page = Number(sp.page ?? 1);
  const status = sp.status ?? (filter === 'today' ? 'today' : filter === 'upcoming' ? 'upcoming' : filter === 'overdue' ? 'overdue' : filter === 'completed' ? 'done' : 'active');
  const sort = (sp.sort as 'deadline' | 'created' | 'priority' | undefined) ?? (filter === 'completed' ? 'created' : 'deadline');

  const supabase = await createClient();
  const [{ rows, count }, clients, categories] = await Promise.all([
    listTasks({
      assignee: session.userId, status, page, todayRange: periodRange('today', session.tz), sort,
      q: sp.q, priority: sp.priority, client: sp.client, category: sp.category,
    }),
    supabase.from('clients').select('id, name').eq('is_active', true).order('name'),
    supabase.from('task_categories').select('id, name').eq('is_active', true).order('sort_order'),
  ]);
  const filtered = ['q', 'priority', 'client', 'category'].some((k) => sp[k]);

  return (
    <div>
      <PageHeader
        title="My Tasks"
        description="Everything assigned to you. Start, update, upload and comment right from each task."
        actions={
          <ViewToggle value={view} cookie={VIEW_COOKIE} items={[
            { value: 'cards', label: 'Cards', icon: <LayoutGrid className="h-4 w-4" /> },
            { value: 'rows', label: 'Rows', icon: <List className="h-4 w-4" /> },
          ]} />
        }
      />
      <div className="mb-4 space-y-3"><InstallPrompt /><PushPrompt /></div>
      <div className="mb-3">
        <SegmentedLinks param="filter" value={sp.status ? '__' : filter} items={[
          { value: '', label: 'All open' }, { value: 'today', label: 'Today' }, { value: 'upcoming', label: 'Upcoming' },
          { value: 'overdue', label: 'Overdue' }, { value: 'completed', label: 'Completed' },
        ]} />
      </div>
      <div className="mb-4">
        <TaskFilters
          showStatus={false} showAssignee={false} showSort
          options={{ clients: clients.data ?? [], categories: categories.data ?? [] }}
        />
      </div>
      {rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ListTodo className="h-5 w-5" />}
            title={filtered ? 'No tasks match these filters' : 'No tasks here'}
            description={filtered ? 'Try clearing a filter.' : filter === 'overdue' ? 'Nothing overdue — great.' : 'New assignments will appear here instantly.'}
          />
        </Card>
      ) : view === 'rows' ? (
        <Card>
          <TaskTable tasks={rows} variant="mine" />
          <Pagination page={page} pageSize={PAGE_SIZE} total={count} />
        </Card>
      ) : (
        <>
          <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">{rows.map((t) => <TaskCard key={t.id} task={t} />)}</div>
          <div className="mt-4 card"><Pagination page={page} pageSize={PAGE_SIZE} total={count} /></div>
        </>
      )}
    </div>
  );
}
