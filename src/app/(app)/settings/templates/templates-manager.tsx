'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button, Card, CardHeader, Field, Input, Select, Textarea } from '@/components/ui/primitives';
import { Dialog, DialogBody, DialogContent, DialogFooter } from '@/components/ui/overlays';
import { CategoryIcon, PriorityBadge } from '@/components/task-badges';
import { CustomFieldsEditor } from '@/components/tasks/custom-fields';
import { deleteTemplateAction, saveTemplateAction } from '@/app/actions/settings';
import { PRIORITIES, PRIORITY_META } from '@/lib/constants';
import type { Category, Template, TaskPriority } from '@/lib/types';

export function TemplatesManager({ templates, categories, clients }: { templates: Template[]; categories: Category[]; clients: { id: string; name: string }[] }) {
  const router = useRouter();
  const [edit, setEdit] = React.useState<Partial<Template> | null>(null);
  return (
    <Card>
      <CardHeader title="Task templates" description="One click in Quick Assign fills title, category, priority, instructions and fields."
        action={<Button size="sm" onClick={() => setEdit({ priority: 'normal', custom_fields: {}, category_id: categories[0]?.id })}><Plus className="h-4 w-4" /> New template</Button>} />
      {templates.length === 0 ? <p className="px-5 py-6 text-sm text-slate-500">No templates yet.</p> : (
        <ul className="divide-y divide-slate-100">
          {templates.map((t) => {
            const cat = categories.find((c) => c.id === t.category_id);
            return (
              <li key={t.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <CategoryIcon icon={cat?.icon} color={cat?.color} />
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-slate-900">{t.name}</div>
                  <div className="text-xs text-slate-500">{cat?.name} · “{t.title}”{t.client_id ? ` · ${clients.find((c) => c.id === t.client_id)?.name ?? ''}` : ''}{t.default_due_days != null ? ` · due in ${t.default_due_days} day(s)` : ''}</div>
                </div>
                <PriorityBadge priority={t.priority} />
                <Button variant="ghost" size="sm" onClick={() => setEdit(t)}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                <Button variant="ghost" size="sm" onClick={() => setEdit({ ...t, id: undefined, name: `${t.name} (copy)` })}><Copy className="h-3.5 w-3.5" /></Button>
                <Button variant="ghost" size="sm" onClick={async () => { if (!confirm(`Delete template ${t.name}?`)) return; const r = await deleteTemplateAction(t.id); if (!r.ok) toast.error(r.error); else router.refresh(); }}><Trash2 className="h-3.5 w-3.5" /></Button>
              </li>
            );
          })}
        </ul>
      )}
      {edit && <TemplateDialog t={edit} categories={categories} clients={clients} onClose={() => setEdit(null)} />}
    </Card>
  );
}

function TemplateDialog({ t, categories, clients, onClose }: { t: Partial<Template>; categories: Category[]; clients: { id: string; name: string }[]; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = React.useState({
    name: t.name ?? '', title: t.title ?? '', category_id: t.category_id ?? '', client_id: t.client_id ?? '', priority: (t.priority ?? 'normal') as TaskPriority,
    instructions: t.instructions ?? '', custom_fields: (t.custom_fields ?? {}) as Record<string, unknown>, default_due_days: t.default_due_days != null ? String(t.default_due_days) : '',
  });
  const [busy, setBusy] = React.useState(false);
  const cat = categories.find((c) => c.id === f.category_id);
  async function save() {
    setBusy(true);
    const r = await saveTemplateAction(t.id ?? null, {
      ...f, client_id: f.client_id || null, default_due_days: f.default_due_days === '' ? null : Number(f.default_due_days),
      custom_fields: Object.fromEntries(Object.entries(f.custom_fields).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, String(v)])),
    });
    setBusy(false);
    if (!r.ok) { toast.error(r.error); return; }
    toast.success(r.message); onClose(); router.refresh();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={t.id ? 'Edit template' : 'New template'} size="lg">
        <DialogBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Template name" required><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Instagram Reel Editing" /></Field>
            <Field label="Default task title" required><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
            <Field label="Category" required><Select value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value, custom_fields: {} })}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            <Field label="Client" hint="Optional — leave empty to choose each time"><Select value={f.client_id} onChange={(e) => setF({ ...f, client_id: e.target.value })}><option value="">Select client at assignment</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            <Field label="Default priority"><Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as TaskPriority })}>{PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_META[p].label}</option>)}</Select></Field>
            <Field label="Default deadline (days from now)" hint="0 = today, 1 = tomorrow"><Input type="number" min={0} value={f.default_due_days} onChange={(e) => setF({ ...f, default_due_days: e.target.value })} /></Field>
          </div>
          <Field label="Instructions"><Textarea rows={3} value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} /></Field>
          {cat && <CustomFieldsEditor schema={cat.field_schema} values={f.custom_fields} onChange={(v) => setF({ ...f, custom_fields: v })} />}
        </DialogBody>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Save template</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
