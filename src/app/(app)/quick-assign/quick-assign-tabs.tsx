'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Copy, Plus, Trash2, Zap } from 'lucide-react';
import { Button, Card, Input, Select } from '@/components/ui/primitives';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlays';
import { TaskForm } from '@/components/tasks/task-form';
import { bulkCreateTasksAction } from '@/app/actions/tasks';
import type { Lookups } from '@/lib/data';
import type { TaskPriority } from '@/lib/types';
import { PRIORITIES, PRIORITY_META } from '@/lib/constants';
import { deadlinePreset, zonedInputToIso } from '@/lib/dates';
import { cn } from '@/lib/utils';

interface Row {
  key: number;
  title: string;
  client_id: string;
  category_id: string;
  assignee: string;
  deadline: string;
  priority: TaskPriority;
  instructions: string;
  error?: string;
}

export function QuickAssignTabs({ lookups, tz, canAssign, maxUploadMb }: { lookups: Lookups; tz: string; canAssign: boolean; maxUploadMb: number }) {
  return (
    <Tabs defaultValue="quick">
      <TabsList className="mb-5">
        <TabsTrigger value="quick"><Zap className="h-4 w-4" /> Quick assign</TabsTrigger>
        {canAssign && <TabsTrigger value="bulk"><Copy className="h-4 w-4" /> Bulk assign</TabsTrigger>}
      </TabsList>
      <TabsContent value="quick">
        <Card className="p-5">
          <TaskForm lookups={lookups} tz={tz} canAssign={canAssign} maxUploadMb={maxUploadMb} variant="page" />
        </Card>
      </TabsContent>
      {canAssign && (
        <TabsContent value="bulk">
          <BulkAssign lookups={lookups} tz={tz} />
        </TabsContent>
      )}
    </Tabs>
  );
}

function BulkAssign({ lookups, tz }: { lookups: Lookups; tz: string }) {
  const router = useRouter();
  const counter = React.useRef(1);
  const blank = (prev?: Row): Row => ({
    key: counter.current++, title: '', client_id: prev?.client_id ?? '', category_id: prev?.category_id ?? lookups.categories[0]?.id ?? '',
    assignee: '', deadline: prev?.deadline ?? deadlinePreset('tomorrow', tz), priority: prev?.priority ?? 'normal', instructions: '',
  });
  const [rows, setRows] = React.useState<Row[]>(() => [blank(), blank(), blank()]);
  const [busy, setBusy] = React.useState(false);

  const set = (key: number, patch: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch, error: undefined } : x)));
  const filled = rows.filter((r) => r.title.trim());

  async function submit() {
    const invalid = filled.map((r) => ({ r, e: !r.category_id ? 'Category required' : !r.assignee ? 'Assignee required' : !r.deadline ? 'Deadline required' : '' })).filter((x) => x.e);
    if (!filled.length) { toast.error('Add a title to at least one row.'); return; }
    if (invalid.length) {
      setRows((rs) => rs.map((x) => { const bad = invalid.find((i) => i.r.key === x.key); return bad ? { ...x, error: bad.e } : x; }));
      toast.error('Some rows are incomplete.');
      return;
    }
    setBusy(true);
    const res = await bulkCreateTasksAction(filled.map((r) => ({
      title: r.title, client_id: r.client_id || null, category_id: r.category_id, primary_assignee_id: r.assignee, assignee_ids: [r.assignee],
      deadline: zonedInputToIso(r.deadline, tz), priority: r.priority, instructions: r.instructions || null, status: 'assigned',
    })));
    setBusy(false);
    if (!res.ok) { toast.error(res.error); return; }
    const { created, failed } = res.data!;
    if (created) toast.success(`${created} task${created > 1 ? 's' : ''} assigned`);
    if (failed.length) {
      toast.error(`${failed.length} row${failed.length > 1 ? 's' : ''} failed — see highlighted rows`);
      const failedKeys = new Map(failed.map((f) => [filled[f.index].key, f.error]));
      setRows((rs) => [...rs.filter((x) => failedKeys.has(x.key)).map((x) => ({ ...x, error: failedKeys.get(x.key) })), blank()]);
    } else {
      setRows([blank(filled[filled.length - 1]), blank(filled[filled.length - 1]), blank(filled[filled.length - 1])]);
    }
    router.refresh();
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
        <p className="text-sm text-slate-600">One row per task. Empty rows are ignored. Client, category, deadline and priority carry over when you add a row.</p>
        <Button onClick={submit} loading={busy}><Zap className="h-4 w-4" /> Assign {filled.length || ''} task{filled.length === 1 ? '' : 's'}</Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1000px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-slate-500">
              <th className="w-8 px-3 py-2 font-medium">#</th>
              <th className="px-2 py-2 font-medium">Title *</th>
              <th className="px-2 py-2 font-medium">Client</th>
              <th className="px-2 py-2 font-medium">Category *</th>
              <th className="px-2 py-2 font-medium">Assignee *</th>
              <th className="px-2 py-2 font-medium">Deadline *</th>
              <th className="px-2 py-2 font-medium">Priority</th>
              <th className="px-2 py-2 font-medium">Instructions</th>
              <th className="w-20 px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <React.Fragment key={r.key}>
                <tr className={cn('border-b border-slate-100', r.error && 'bg-red-50/60')}>
                  <td className="px-3 py-2 text-xs text-slate-400">{i + 1}</td>
                  <td className="px-2 py-2"><Input value={r.title} onChange={(e) => set(r.key, { title: e.target.value })} placeholder="Task title" aria-label={`Row ${i + 1} title`} /></td>
                  <td className="px-2 py-2">
                    <Select value={r.client_id} onChange={(e) => set(r.key, { client_id: e.target.value })} aria-label="Client">
                      <option value="">—</option>
                      {lookups.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </Select>
                  </td>
                  <td className="px-2 py-2">
                    <Select value={r.category_id} onChange={(e) => set(r.key, { category_id: e.target.value })} aria-label="Category">
                      {lookups.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </Select>
                  </td>
                  <td className="px-2 py-2">
                    <Select value={r.assignee} onChange={(e) => set(r.key, { assignee: e.target.value })} aria-label="Assignee">
                      <option value="">Select…</option>
                      {lookups.people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                    </Select>
                  </td>
                  <td className="px-2 py-2"><Input type="datetime-local" value={r.deadline} onChange={(e) => set(r.key, { deadline: e.target.value })} aria-label="Deadline" /></td>
                  <td className="px-2 py-2">
                    <Select value={r.priority} onChange={(e) => set(r.key, { priority: e.target.value as TaskPriority })} aria-label="Priority">
                      {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_META[p].label}</option>)}
                    </Select>
                  </td>
                  <td className="px-2 py-2"><Input value={r.instructions} onChange={(e) => set(r.key, { instructions: e.target.value })} placeholder="Optional" /></td>
                  <td className="px-2 py-2">
                    <div className="flex">
                      <Button variant="ghost" size="icon" title="Duplicate row" onClick={() => setRows((rs) => { const idx = rs.findIndex((x) => x.key === r.key); const copy = { ...r, key: counter.current++, error: undefined }; return [...rs.slice(0, idx + 1), copy, ...rs.slice(idx + 1)]; })}><Copy className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" title="Remove row" disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  </td>
                </tr>
                {r.error && <tr><td /><td colSpan={8} className="px-2 pb-2 text-xs text-red-600">{r.error}</td></tr>}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-5 py-3">
        <Button variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, blank(rs[rs.length - 1])])}><Plus className="h-4 w-4" /> Add row</Button>
      </div>
    </Card>
  );
}
