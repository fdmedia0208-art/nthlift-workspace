'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/overlays';
import { useApp } from '@/components/shell/app-context';
import { deleteTaskAction } from '@/app/actions/tasks';
import { cn } from '@/lib/utils';

/** Trash icon shown on task rows/cards for people allowed to delete tasks (admins). */
export function DeleteTaskButton({ task, className, size = 'md' }: {
  task: { id: string; task_number: number; title: string };
  className?: string;
  size?: 'sm' | 'md';
}) {
  const { can } = useApp();
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  if (!can('tasks.delete')) return null;

  async function remove() {
    setBusy(true);
    const r = await deleteTaskAction(task.id);
    setBusy(false);
    if (!r.ok) { toast.error(r.error); return; }
    setOpen(false);
    toast.success(`Task #${task.task_number} deleted`);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        draggable={false}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}
        onMouseDown={(e) => e.stopPropagation()}
        title="Delete task"
        aria-label={`Delete task #${task.task_number}`}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:bg-red-50 focus-visible:text-red-600',
          size === 'sm' ? 'h-6 w-6' : 'h-7 w-7',
          className,
        )}
      >
        <Trash2 className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete task #${task.task_number}?`}
        description={<>“{task.title}” will be permanently removed with its files, comments and history. This can’t be undone.</>}
        confirmLabel="Delete task"
        danger
        loading={busy}
        onConfirm={remove}
      />
    </>
  );
}
