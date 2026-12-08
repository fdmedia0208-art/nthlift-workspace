import Link from 'next/link';
import { DeleteTaskButton } from '@/components/tasks/delete-task-button';
import { ClipboardCheck, ExternalLink } from 'lucide-react';
import { requirePermission } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { PERSON } from '@/lib/data';
import { fmt } from '@/lib/dates';
import { Avatar, Card, EmptyState, PageHeader } from '@/components/ui/primitives';
import { CategoryBadge, DeadlineBadge, PriorityBadge } from '@/components/task-badges';
import { SubmissionCard } from '@/components/tasks/task-files';
import { SegmentedLinks } from '@/components/tasks/task-views';
import type { Attachment, Submission, TaskPriority, TaskStatus } from '@/lib/types';

export const metadata = { title: 'Review Center' };

type Row = Submission & {
  task: {
    id: string; task_number: number; title: string; status: TaskStatus; priority: TaskPriority; deadline: string | null; revision_count: number;
    client: { name: string } | null; category: { name: string; color: string; icon: string } | null;
  };
};

export default async function ReviewPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePermission('reviews.approve');
  const sp = await searchParams;
  const tab = sp.tab === 'reviewed' ? 'reviewed' : 'pending';
  const supabase = await createClient();

  let q = supabase.from('task_submissions')
    .select(`*, submitter:profiles!task_submissions_submitted_by_fkey(${PERSON}), reviewer:profiles!task_submissions_reviewed_by_fkey(${PERSON}),
      task:tasks!inner(id, task_number, title, status, priority, deadline, revision_count, client:clients(name), category:task_categories(name, color, icon))`)
    .limit(50);
  q = tab === 'pending'
    ? q.eq('status', 'pending').order('created_at', { ascending: true })
    : q.in('status', ['approved', 'revision_requested']).order('reviewed_at', { ascending: false });
  const { data } = await q;
  const subs = (data ?? []) as unknown as Row[];

  const taskIds = [...new Set(subs.map((s) => s.task.id))];
  const [{ data: atts }, { data: history }, { data: reviewable }] = await Promise.all([
    taskIds.length
      ? supabase.from('task_attachments').select(`*, uploader:profiles!task_attachments_uploaded_by_fkey(${PERSON})`).in('task_id', taskIds).not('submission_id', 'is', null)
      : Promise.resolve({ data: [] }),
    taskIds.length
      ? supabase.from('task_submissions').select(`*, submitter:profiles!task_submissions_submitted_by_fkey(${PERSON}), reviewer:profiles!task_submissions_reviewed_by_fkey(${PERSON})`).in('task_id', taskIds).neq('status', 'pending').order('version_number', { ascending: false })
      : Promise.resolve({ data: [] }),
    Promise.all(taskIds.map(async (id) => [id, (await supabase.rpc('can_review_task', { p_task: id })).data] as const)).then((r) => ({ data: Object.fromEntries(r) })),
  ]);
  const attachments = (atts ?? []) as Attachment[];
  const previous = (history ?? []) as Submission[];

  return (
    <div>
      <PageHeader title="Review Center" description="Approve work, request revisions, or leave feedback. Your own submissions are never shown for approval." />
      <div className="mb-4">
        <SegmentedLinks param="tab" value={tab === 'pending' ? '' : 'reviewed'} items={[{ value: '', label: 'Waiting for review' }, { value: 'reviewed', label: 'Recently reviewed' }]} />
      </div>
      {subs.length === 0 ? (
        <Card><EmptyState icon={<ClipboardCheck className="h-5 w-5" />} title={tab === 'pending' ? 'Nothing waiting for review' : 'No reviews yet'} description="Submissions appear here the moment an employee submits work." /></Card>
      ) : (
        <div className="space-y-4">
          {subs.map((s) => {
            const prev = previous.filter((p) => p.task_id === s.task.id && p.id !== s.id);
            const canReview = !!(reviewable as Record<string, boolean>)[s.task.id];
            return (
              <Card key={s.id} className="overflow-hidden">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border bg-slate-50/60 px-5 py-3.5">
                  <div className="flex min-w-0 items-start gap-1.5">
                  <div className="min-w-0">
                    <Link href={`/tasks/${s.task.id}`} className="inline-flex items-center gap-1.5 font-semibold text-slate-900 hover:text-navy-800">
                      <span className="font-mono text-xs text-slate-400">#{s.task.task_number}</span>{s.task.title}<ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span>{s.task.client?.name ?? 'No client'}</span>
                      <CategoryBadge category={s.task.category} />
                      <span className="inline-flex items-center gap-1"><Avatar name={s.submitter?.full_name} src={s.submitter?.avatar_url} size={16} className="ring-0" />{s.submitter?.full_name}</span>
                      <span>Submitted {fmt(s.created_at, session.tz, 'dd MMM, HH:mm')}</span>
                      {s.task.revision_count > 0 && <span className="text-orange-700">Revision round {s.task.revision_count}</span>}
                    </div>
                  </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <PriorityBadge priority={s.task.priority} />
                    <DeadlineBadge deadline={s.task.deadline} status={s.task.status} tz={session.tz} />
                    <DeleteTaskButton task={s.task} className="-mr-1.5" />
                  </div>
                </div>
                <div className="space-y-3 p-4">
                  <SubmissionCard s={s} attachments={attachments} canReview={canReview && tab === 'pending'} taskId={s.task.id} />
                  {!canReview && tab === 'pending' && <p className="text-xs text-slate-500">You are assigned to this task, so another reviewer must approve it.</p>}
                  {tab === 'pending' && prev.length > 0 && (
                    <details className="rounded-lg border border-slate-200">
                      <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-slate-700">Previous versions ({prev.length})</summary>
                      <div className="space-y-2 border-t border-slate-100 p-3">
                        {prev.map((p) => <SubmissionCard key={p.id} s={p} attachments={attachments} canReview={false} taskId={s.task.id} defaultOpen={false} />)}
                      </div>
                    </details>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
