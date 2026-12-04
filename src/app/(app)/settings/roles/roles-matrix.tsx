'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Card, CardHeader, Input } from '@/components/ui/primitives';
import { createRoleAction, deleteRoleAction, setRolePermissionAction } from '@/app/actions/settings';

export function RolesMatrix({ roles, permissions, granted }: {
  roles: { id: string; name: string; description: string | null; is_system: boolean }[];
  permissions: { key: string; label: string; description: string | null; category: string }[];
  granted: string[];
}) {
  const router = useRouter();
  const [set, setSet] = React.useState(new Set(granted));
  const [name, setName] = React.useState('');
  React.useEffect(() => setSet(new Set(granted)), [granted]);
  const cats = [...new Set(permissions.map((p) => p.category))];

  async function toggle(role: string, key: string, on: boolean) {
    const k = `${role}:${key}`;
    setSet((s) => { const n = new Set(s); if (on) n.add(k); else n.delete(k); return n; });
    const r = await setRolePermissionAction(role, key, on);
    if (!r.ok) { toast.error(r.error); setSet((s) => { const n = new Set(s); if (on) n.delete(k); else n.add(k); return n; }); }
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Permission matrix" description="Changes apply immediately and are enforced by the database. Employees can always see and work on tasks assigned to them; nobody can approve their own work." />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-b border-border text-left text-xs text-slate-500">
              <th className="px-5 py-2.5 font-medium">Permission</th>
              {roles.map((r) => (
                <th key={r.id} className="px-3 py-2.5 text-center font-medium">
                  <div>{r.name}</div>
                  {!r.is_system && <button className="mt-0.5 text-[11px] text-red-600 hover:underline" onClick={async () => { const x = await deleteRoleAction(r.id); if (!x.ok) toast.error(x.error); else router.refresh(); }}><Trash2 className="inline h-3 w-3" /> delete</button>}
                </th>
              ))}
            </tr></thead>
            <tbody>
              {cats.map((c) => (
                <React.Fragment key={c}>
                  <tr><td colSpan={roles.length + 1} className="bg-slate-50 px-5 py-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">{c}</td></tr>
                  {permissions.filter((p) => p.category === c).map((p) => (
                    <tr key={p.key} className="border-b border-slate-100">
                      <td className="px-5 py-2"><div className="font-medium text-slate-800">{p.label}</div><div className="text-xs text-slate-500">{p.description}</div></td>
                      {roles.map((r) => (
                        <td key={r.id} className="px-3 py-2 text-center">
                          <input type="checkbox" className="h-4 w-4 accent-navy-900" aria-label={`${r.name}: ${p.label}`}
                            checked={r.id === 'super_admin' || set.has(`${r.id}:${p.key}`)} disabled={r.id === 'super_admin'}
                            onChange={(e) => toggle(r.id, p.key, e.target.checked)} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card>
        <CardHeader title="Custom role" description="For example “Senior Editor” or “Client Servicing”." />
        <div className="flex flex-wrap gap-2 px-5 py-4">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Role name" className="max-w-xs" />
          <Button variant="outline" disabled={!name.trim()} onClick={async () => { const r = await createRoleAction(name, ''); if (!r.ok) toast.error(r.error); else { setName(''); toast.success(r.message); router.refresh(); } }}><Plus className="h-4 w-4" /> Add role</Button>
        </div>
      </Card>
    </div>
  );
}
