import { ListTodo } from 'lucide-react';
import { requireSession } from '@/lib/session';
import { listTasks } from '@/lib/data';
import { periodRange } from '@/lib/dates';
import { PAGE_SIZE } from '@/lib/constants';
import { Card, EmptyState, PageHeader } from '@/components/ui/primitives';
import { Pagination, SegmentedLinks, TaskCard } from '@/components/tasks/task-views';
import { PushPrompt } from '@/components/push-notifications';
import { InstallPrompt } from '@/components/install-app';

export const metadata = { title: 'My Tasks' };

export default async function MyTasksPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requireSession();
  const sp = await searchParams;
  const filter = sp.filter ?? '';
  const page = Number(sp.page ?? 1);
  const status = sp.status ?? (filter === 'today' ? 'today' : filter === 'upcoming' ? 'upcoming' : filter === 'overdue' ? 'overdue' : filter === 'completed' ? 'done' : 'active');
  const { rows, count } = await listTasks({
    assignee: session.userId, status, page, todayRange: periodRange('today', session.tz),
    sort: filter === 'completed' ? 'created' : 'deadline',
  });

  return (
    <div>
      <PageHeader title="My Tasks" description="Everything assigned to you. Start, update, upload and comment right from each card." />
      <div className="mb-4 space-y-3"><InstallPrompt /><PushPrompt /></div>
      <div className="mb-4">
        <SegmentedLinks param="filter" value={sp.status ? '__' : filter} items={[
          { value: '', label: 'All open' }, { value: 'today', label: 'Today' }, { value: 'upcoming', label: 'Upcoming' },
          { value: 'overdue', label: 'Overdue' }, { value: 'completed', label: 'Completed' },
        ]} />
      </div>
      {rows.length === 0 ? (
        <Card><EmptyState icon={<ListTodo className="h-5 w-5" />} title="No tasks here" description={filter === 'overdue' ? 'Nothing overdue — great.' : 'New assignments will appear here instantly.'} /></Card>
      ) : (
        <>
          <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">{rows.map((t) => <TaskCard key={t.id} task={t} />)}</div>
          <div className="mt-4 card"><Pagination page={page} pageSize={PAGE_SIZE} total={count} /></div>
        </>
      )}
    </div>
  );
}
