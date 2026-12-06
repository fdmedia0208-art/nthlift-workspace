'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { KeyRound, MoreHorizontal, Pencil, Plus, Trash2, UserPlus } from 'lucide-react';
import { Avatar, Badge, Button, Card, CardHeader, Checkbox, Field, Input, Select } from '@/components/ui/primitives';
import { Combobox, Dialog, DialogBody, DialogContent, DialogFooter, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, MultiCombobox } from '@/components/ui/overlays';
import { createUserAction, deleteTeamAction, deleteUserAction, resetUserPasswordAction, saveTeamAction, updateUserAction } from '@/app/actions/settings';
import type { Profile } from '@/lib/types';

interface Props {
  users: Profile[]; roles: { id: string; name: string }[]; teams: { id: string; name: string; lead_id: string | null }[];
  members: { team_id: string; profile_id: string }[]; isSuperAdmin: boolean; selfId: string; adminConfigured: boolean;
}

export function UsersManager({ users, roles, teams, members, isSuperAdmin, selfId, adminConfigured }: Props) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = React.useState(false);
  const [editTeam, setEditTeam] = React.useState<{ id: string | null; name: string; lead_id: string | null; members: string[] } | null>(null);
  const roleName = (id: string) => roles.find((r) => r.id === id)?.name ?? id;
  const roleOptions = roles.filter((r) => r.id !== 'super_admin' || isSuperAdmin);

  async function update(id: string, patch: Parameters<typeof updateUserAction>[1]) {
    const r = await updateUserAction(id, patch);
    if (!r.ok) toast.error(r.error); else { toast.success(r.message); router.refresh(); }
  }

  return (
    <div className="space-y-5">
      {!adminConfigured && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <b>SUPABASE_SERVICE_ROLE_KEY</b> is not set on the server, so new accounts can’t be created from here yet. You can still invite users from the Supabase dashboard (Authentication → Users) and manage their roles below.
        </div>
      )}
      <Card>
        <CardHeader title={`People (${users.length})`} description="Roles decide what each person can see and do." action={<Button size="sm" onClick={() => setCreateOpen(true)}><UserPlus className="h-4 w-4" /> Add user</Button>} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead><tr className="border-b border-border text-left text-xs text-slate-500">
              <th className="px-5 py-2 font-medium">Name</th><th className="px-3 py-2 font-medium">Role</th><th className="px-3 py-2 font-medium">Job title</th>
              <th className="px-3 py-2 font-medium">WhatsApp no.</th><th className="px-3 py-2 font-medium">Capacity (h/wk)</th><th className="px-3 py-2 font-medium">Status</th><th className="w-12" />
            </tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className={`border-b border-slate-100 last:border-0 ${!u.is_active ? 'opacity-60' : ''}`}>
                  <td className="px-5 py-2.5"><div className="flex items-center gap-2.5"><Avatar name={u.full_name} src={u.avatar_url} size={28} className="ring-0" /><div><div className="font-medium text-slate-900">{u.full_name}{u.id === selfId && <span className="ml-1 text-xs text-slate-400">(you)</span>}</div><div className="text-xs text-slate-500">{u.email}</div></div></div></td>
                  <td className="px-3 py-2.5">
                    {u.role_id === 'super_admin' && !isSuperAdmin ? <Badge className="bg-navy-50 text-navy-800 ring-navy-200">{roleName(u.role_id)}</Badge> : (
                      <Select value={u.role_id} onChange={(e) => update(u.id, { role_id: e.target.value })} className="h-8 w-auto text-[13px]" aria-label="Role">
                        {roleOptions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                      </Select>
                    )}
                  </td>
                  <td className="px-3 py-2.5"><InlineText value={u.job_title ?? ''} onSave={(v) => update(u.id, { job_title: v || null })} /></td>
                  <td className="px-3 py-2.5"><InlineText value={u.phone ?? ''} type="tel" placeholder="+971…" onSave={(v) => update(u.id, { phone: v || null })} /></td>
                  <td className="px-3 py-2.5"><InlineText value={u.weekly_capacity_hours?.toString() ?? ''} type="number" placeholder="default" onSave={(v) => update(u.id, { weekly_capacity_hours: v ? Number(v) : null })} /></td>
                  <td className="px-3 py-2.5">{u.is_active ? <Badge className="bg-emerald-50 text-emerald-700 ring-emerald-200">Active</Badge> : <Badge className="bg-slate-100 text-slate-600 ring-slate-200">Deactivated</Badge>}</td>
                  <td className="px-2">
                    {u.id !== selfId && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="User actions"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent>
                          <DropdownMenuItem onSelect={() => update(u.id, { is_active: !u.is_active })}>{u.is_active ? 'Deactivate account' : 'Reactivate account'}</DropdownMenuItem>
                          <DropdownMenuItem onSelect={async () => { const r = await resetUserPasswordAction(u.email); if (r.ok) toast.success(r.message); else toast.error(r.error); }}><KeyRound className="h-4 w-4" /> Send password reset</DropdownMenuItem>
                          <DropdownMenuItem danger onSelect={async () => { if (!confirm(`Delete ${u.full_name}? Only possible if they have no task history.`)) return; const r = await deleteUserAction(u.id); if (!r.ok) toast.error(r.error); else { toast.success(r.message); router.refresh(); } }}><Trash2 className="h-4 w-4" /> Delete user</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHeader title="Teams" description="Team leads see and review their team members’ tasks." action={<Button size="sm" variant="outline" onClick={() => setEditTeam({ id: null, name: '', lead_id: null, members: [] })}><Plus className="h-4 w-4" /> New team</Button>} />
        {teams.length === 0 ? <p className="px-5 py-6 text-sm text-slate-500">No teams yet.</p> : (
          <ul className="divide-y divide-slate-100">
            {teams.map((t) => {
              const m = members.filter((x) => x.team_id === t.id).map((x) => users.find((u) => u.id === x.profile_id)).filter(Boolean) as Profile[];
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-slate-900">{t.name}</div>
                    <div className="text-xs text-slate-500">Lead: {users.find((u) => u.id === t.lead_id)?.full_name ?? '—'} · {m.length} member{m.length === 1 ? '' : 's'}: {m.map((x) => x.full_name).join(', ')}</div>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setEditTeam({ id: t.id, name: t.name, lead_id: t.lead_id, members: m.map((x) => x.id) })}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                  <Button variant="ghost" size="sm" onClick={async () => { if (!confirm(`Delete team ${t.name}?`)) return; const r = await deleteTeamAction(t.id); if (!r.ok) toast.error(r.error); else router.refresh(); }}><Trash2 className="h-3.5 w-3.5" /></Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {createOpen && <CreateUserDialog roles={roleOptions} onClose={() => setCreateOpen(false)} />}
      {editTeam && <TeamDialog team={editTeam} users={users.filter((u) => u.is_active)} onClose={() => setEditTeam(null)} />}
    </div>
  );
}

function InlineText({ value, onSave, type = 'text', placeholder }: { value: string; onSave: (v: string) => void; type?: string; placeholder?: string }) {
  const [v, setV] = React.useState(value);
  React.useEffect(() => setV(value), [value]);
  return <Input type={type} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} className="h-8 max-w-40 text-[13px]" />;
}

function CreateUserDialog({ roles, onClose }: { roles: { id: string; name: string }[]; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = React.useState({ email: '', full_name: '', job_title: '', role_id: 'employee', password: '', send_invite: false });
  const [busy, setBusy] = React.useState(false);
  async function save() {
    setBusy(true);
    const r = await createUserAction(f);
    setBusy(false);
    if (!r.ok) { toast.error(r.error); return; }
    toast.success(r.message); onClose(); router.refresh();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Add user" description="Create an account with a temporary password, or email an invitation.">
        <DialogBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" required><Input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
            <Field label="Work email" required><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Job title"><Input value={f.job_title} onChange={(e) => setF({ ...f, job_title: e.target.value })} placeholder="Video Editor" /></Field>
            <Field label="Role"><Select value={f.role_id} onChange={(e) => setF({ ...f, role_id: e.target.value })}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>
          </div>
          <Checkbox label="Email an invitation link instead of setting a password" checked={f.send_invite} onChange={(e) => setF({ ...f, send_invite: e.target.checked })} />
          {!f.send_invite && <Field label="Temporary password" hint="Share it privately; they can change it in their profile"><Input type="text" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={busy}>{f.send_invite ? 'Send invite' : 'Create user'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TeamDialog({ team, users, onClose }: { team: { id: string | null; name: string; lead_id: string | null; members: string[] }; users: Profile[]; onClose: () => void }) {
  const router = useRouter();
  const [t, setT] = React.useState(team);
  const [busy, setBusy] = React.useState(false);
  const opts = users.map((u) => ({ value: u.id, label: u.full_name, hint: u.job_title ?? undefined }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={team.id ? 'Edit team' : 'New team'}>
        <DialogBody className="space-y-4">
          <Field label="Team name" required><Input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} placeholder="Video team" /></Field>
          <Field label="Team lead" hint="Give this person the Team Lead role so they can review"><Combobox options={opts} value={t.lead_id} onChange={(v) => setT({ ...t, lead_id: v })} allowClear /></Field>
          <Field label="Members"><MultiCombobox options={opts} values={t.members} onChange={(v) => setT({ ...t, members: v })} /></Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={busy} onClick={async () => { setBusy(true); const r = await saveTeamAction(t.id, t.name, t.lead_id, t.members); setBusy(false); if (!r.ok) toast.error(r.error); else { toast.success(r.message); onClose(); router.refresh(); } }}>Save team</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
