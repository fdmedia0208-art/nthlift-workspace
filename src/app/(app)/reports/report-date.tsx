'use client';
import { Input } from '@/components/ui/primitives';
import { useQueryUpdater } from '@/components/tasks/task-views';

export function ReportDatePicker({ value }: { value: string }) {
  const update = useQueryUpdater();
  return <Input type="date" value={value} onChange={(e) => update({ date: e.target.value })} className="w-auto" aria-label="Report date" />;
}
