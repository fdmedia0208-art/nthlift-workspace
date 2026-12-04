'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Badge, Button, Card, CardHeader, Checkbox, Field, Input, Select } from '@/components/ui/primitives';
import { Dialog, DialogBody, DialogContent, DialogFooter } from '@/components/ui/overlays';
import { CATEGORY_ICON_NAMES, CategoryIcon } from '@/components/task-badges';
import { deleteCategoryAction, saveCategoryAction } from '@/app/actions/settings';
import type { Category, FieldDef } from '@/lib/types';

export function CategoriesManager({ categories }: { categories: Category[] }) {
  const [edit, setEdit] = React.useState<Category | 'new' | null>(null);
  return (
    <Card>
      <CardHeader title="Task categories" description="Each category has its own extra fields, default effort (hours) and complexity weight used in performance metrics."
        action={<Button size="sm" onClick={() => setEdit('new')}><Plus className="h-4 w-4" /> New category</Button>} />
      <ul className="divide-y divide-slate-100">
        {categories.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ background: `${c.color}1A` }}><CategoryIcon icon={c.icon} color={c.color} /></span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 font-medium text-slate-900">{c.name}{!c.is_active && <Badge className="bg-slate-100 text-slate-500 ring-slate-200">Inactive</Badge>}</div>
              <div className="text-xs text-slate-500">{c.field_schema.length} custom field{c.field_schema.length === 1 ? '' : 's'} · {c.estimated_hours} h default · weight {c.complexity_weight}</div>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setEdit(c)}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
          </li>
        ))}
      </ul>
      {edit && <CategoryDialog category={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </Card>
  );
}

function CategoryDialog({ category, onClose }: { category: Category | null; onClose: () => void }) {
  const router = useRouter();
  const [c, setC] = React.useState({
    name: category?.name ?? '', icon: category?.icon ?? 'shapes', color: category?.color ?? '#3A5791',
    estimated_hours: category?.estimated_hours ?? 2, complexity_weight: category?.complexity_weight ?? 1,
    sort_order: category?.sort_order ?? 100, is_active: category?.is_active ?? true, field_schema: (category?.field_schema ?? []) as FieldDef[],
  });
  const [busy, setBusy] = React.useState(false);
  const setField = (i: number, patch: Partial<FieldDef>) => setC((x) => ({ ...x, field_schema: x.field_schema.map((f, j) => (j === i ? { ...f, ...patch } : f)) }));
  const move = (i: number, d: -1 | 1) => setC((x) => { const a = [...x.field_schema]; const [f] = a.splice(i, 1); a.splice(i + d, 0, f); return { ...x, field_schema: a }; });

  async function save() {
    setBusy(true);
    const r = await saveCategoryAction(category?.id ?? null, {
      ...c, estimated_hours: Number(c.estimated_hours), complexity_weight: Number(c.complexity_weight), sort_order: Number(c.sort_order),
      field_schema: c.field_schema.map((f) => ({ ...f, key: f.key || f.label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').replace(/^(\d)/, 'f_$1'), options: f.type === 'select' ? (f.options ?? []).filter(Boolean) : undefined })),
    });
    setBusy(false);
    if (!r.ok) { toast.error(r.error); return; }
    toast.success(r.message); onClose(); router.refresh();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={category ? `Edit ${category.name}` : 'New category'} size="lg">
        <DialogBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_150px_110px]">
            <Field label="Name" required><Input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></Field>
            <Field label="Icon"><Select value={c.icon} onChange={(e) => setC({ ...c, icon: e.target.value })}>{CATEGORY_ICON_NAMES.map((i) => <option key={i} value={i}>{i}</option>)}</Select></Field>
            <Field label="Color"><input type="color" value={c.color} onChange={(e) => setC({ ...c, color: e.target.value })} className="h-9 w-full cursor-pointer rounded-lg border border-slate-300" /></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Default effort (hours)" hint="Used for workload"><Input type="number" min={0} step={0.5} value={c.estimated_hours} onChange={(e) => setC({ ...c, estimated_hours: Number(e.target.value) })} /></Field>
            <Field label="Complexity weight" hint="1 = simple post, 3 = shoot"><Input type="number" min={0.1} step={0.25} value={c.complexity_weight} onChange={(e) => setC({ ...c, complexity_weight: Number(e.target.value) })} /></Field>
            <Field label="Sort order"><Input type="number" value={c.sort_order} onChange={(e) => setC({ ...c, sort_order: Number(e.target.value) })} /></Field>
          </div>
          <Checkbox label="Active (shown in Quick Assign)" checked={c.is_active} onChange={(e) => setC({ ...c, is_active: e.target.checked })} />

          <div>
            <div className="mb-2 flex items-center justify-between"><h4 className="text-sm font-semibold">Custom fields</h4>
              <Button size="sm" variant="outline" onClick={() => setC({ ...c, field_schema: [...c.field_schema, { key: '', label: '', type: 'text' }] })}><Plus className="h-3.5 w-3.5" /> Add field</Button></div>
            {c.field_schema.length === 0 && <p className="text-sm text-slate-500">No extra fields — tasks will only have the standard fields.</p>}
            <div className="space-y-2">
              {c.field_schema.map((f, i) => (
                <div key={i} className="rounded-lg border border-slate-200 p-2.5">
                  <div className="grid gap-2 sm:grid-cols-[1fr_130px_auto]">
                    <Input value={f.label} placeholder="Field label, e.g. Aspect ratio" onChange={(e) => setField(i, { label: e.target.value })} />
                    <Select value={f.type} onChange={(e) => setField(i, { type: e.target.value as FieldDef['type'] })}>
                      {['text', 'textarea', 'number', 'select', 'url', 'date'].map((t) => <option key={t} value={t}>{t === 'select' ? 'dropdown' : t}</option>)}
                    </Select>
                    <div className="flex">
                      <Button variant="ghost" size="icon" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" disabled={i === c.field_schema.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" onClick={() => setC({ ...c, field_schema: c.field_schema.filter((_, j) => j !== i) })} aria-label="Remove field"><X className="h-4 w-4" /></Button>
                    </div>
                  </div>
                  {f.type === 'select' && <Input className="mt-2" value={(f.options ?? []).join(', ')} placeholder="Options, comma separated" onChange={(e) => setField(i, { options: e.target.value.split(',').map((o) => o.trim()) })} />}
                  {f.key && <p className="mt-1 text-[11px] text-slate-400">key: {f.key}</p>}
                </div>
              ))}
            </div>
          </div>
        </DialogBody>
        <DialogFooter>
          {category && !category.is_system && <Button variant="ghost" className="mr-auto text-red-600" onClick={async () => { if (!confirm('Delete category? (Deactivated instead if tasks use it)')) return; const r = await deleteCategoryAction(category.id); if (!r.ok) toast.error(r.error); else { toast.success(r.message); onClose(); router.refresh(); } }}><Trash2 className="h-4 w-4" /> Delete</Button>}
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={busy}>Save category</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
