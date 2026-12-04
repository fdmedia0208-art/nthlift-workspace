import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/session';
import { getTaskDetail } from '@/lib/data';
import { createClient } from '@/lib/supabase/server';
import { TaskDetailView } from './task-detail-view';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from('tasks').select('task_number, title').eq('id', id).maybeSingle();
  return { title: data ? `#${data.task_number} ${data.title}` : 'Task' };
}

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const session = await requireSession();
  const detail = await getTaskDetail(id);
  if (!detail) notFound();

  const supabase = await createClient();
  const [{ data: canManage }, { data: canReview }] = await Promise.all([
    supabase.rpc('can_manage_task', { p_task: id }),
    supabase.rpc('can_review_task', { p_task: id }),
  ]);

  return <TaskDetailView detail={detail} canManage={!!canManage} canReview={!!canReview} tz={session.tz} />;
}
