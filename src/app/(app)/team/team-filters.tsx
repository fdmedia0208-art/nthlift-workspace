'use client';
import { useSearchParams } from 'next/navigation';
import { Select } from '@/components/ui/primitives';
import { useQueryUpdater } from '@/components/tasks/task-views';

export function TeamFilters({ people, categories, clients }: { people: { id: string; full_name: string }[]; categories: { id: string; name: string }[]; clients: { id: string; name: string }[] }) {
  const params = useSearchParams();
  const update = useQueryUpdater();
  return (
    <div className="flex flex-wrap gap-2">
      <Select className="w-auto" value={params.get('employee') ?? ''} onChange={(e) => update({ employee: e.target.value })}>
        <option value="">All employees</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
      </Select>
      <Select className="w-auto" value={params.get('category') ?? ''} onChange={(e) => update({ category: e.target.value })}>
        <option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Select>
      <Select className="w-auto" value={params.get('client') ?? ''} onChange={(e) => update({ client: e.target.value })}>
        <option value="">All clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Select>
    </div>
  );
}
