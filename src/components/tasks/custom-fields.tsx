'use client';
import type { FieldDef } from '@/lib/types';
import { Field, Input, Select, Textarea } from '@/components/ui/primitives';

export function CustomFieldsEditor({ schema, values, onChange }: {
  schema: FieldDef[]; values: Record<string, unknown>; onChange: (v: Record<string, unknown>) => void;
}) {
  if (!schema.length) return null;
  const set = (k: string, v: unknown) => onChange({ ...values, [k]: v });
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {schema.map((f) => {
        const v = (values[f.key] ?? '') as string;
        const id = `cf-${f.key}`;
        const wide = f.type === 'textarea';
        return (
          <Field key={f.key} label={f.label} htmlFor={id} className={wide ? 'sm:col-span-2' : undefined}>
            {f.type === 'select' ? (
              <Select id={id} value={v} onChange={(e) => set(f.key, e.target.value)}>
                <option value="">—</option>
                {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
              </Select>
            ) : f.type === 'textarea' ? (
              <Textarea id={id} rows={3} value={v} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />
            ) : (
              <Input
                id={id}
                type={f.type === 'number' ? 'number' : f.type === 'url' ? 'url' : f.type === 'date' ? 'date' : 'text'}
                value={v}
                placeholder={f.placeholder ?? (f.type === 'url' ? 'https://' : undefined)}
                onChange={(e) => set(f.key, f.type === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value)}
              />
            )}
          </Field>
        );
      })}
    </div>
  );
}

export function CustomFieldsView({ schema, values }: { schema: FieldDef[]; values: Record<string, unknown> }) {
  const entries = schema.filter((f) => values[f.key] !== undefined && values[f.key] !== '' && values[f.key] !== null);
  const extra = Object.keys(values).filter((k) => !schema.some((f) => f.key === k) && values[k] !== '' && values[k] != null);
  if (!entries.length && !extra.length) return null;
  const render = (v: unknown, type?: string) => {
    const s = String(v);
    if (type === 'url' || /^https?:\/\//.test(s)) {
      return <a href={s} target="_blank" rel="noreferrer noopener" className="break-all text-navy-700 underline underline-offset-2">{s}</a>;
    }
    return <span className="whitespace-pre-wrap">{s}</span>;
  };
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {entries.map((f) => (
        <div key={f.key} className={f.type === 'textarea' ? 'sm:col-span-2' : undefined}>
          <dt className="text-xs font-medium text-slate-500">{f.label}</dt>
          <dd className="mt-0.5 text-sm text-slate-900">{render(values[f.key], f.type)}</dd>
        </div>
      ))}
      {extra.map((k) => (
        <div key={k}>
          <dt className="text-xs font-medium text-slate-500">{k.replace(/_/g, ' ')}</dt>
          <dd className="mt-0.5 text-sm text-slate-900">{render(values[k])}</dd>
        </div>
      ))}
    </dl>
  );
}
