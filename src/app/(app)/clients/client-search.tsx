'use client';
import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { Checkbox, Input } from '@/components/ui/primitives';
import { useQueryUpdater } from '@/components/tasks/task-views';

export function ClientSearch() {
  const params = useSearchParams();
  const update = useQueryUpdater();
  const [q, setQ] = React.useState(params.get('q') ?? '');
  React.useEffect(() => {
    const t = setTimeout(() => { if ((params.get('q') ?? '') !== q) update({ q }); }, 300);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clients" className="w-full sm:w-72" />
      <Checkbox label="Show archived" checked={params.get('archived') === '1'} onChange={(e) => update({ archived: e.target.checked ? '1' : null })} />
    </div>
  );
}
