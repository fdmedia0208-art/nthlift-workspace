'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Avatar, Select } from '@/components/ui/primitives';
import { Dialog, DialogBody, DialogContent } from '@/components/ui/overlays';

export type AccessPerson = { profile_id: string; level: 'viewer' | 'editor' };

/**
 * Who can open this client's storage. Admins with "Manage storage" (and "View all storage")
 * already have access; everyone else needs Viewer or Editor here.
 */
export function AccessDialog({ open, onOpenChange, clientId, clientName, access, people }: {
  open: boolean; onOpenChange: (o: boolean) => void; clientId: string; clientName: string;
  access: AccessPerson[]; people: { id: string; full_name: string; avatar_url: string | null; job_title: string | null }[];
}) {
  const router = useRouter();
  const [saving, setSaving] = React.useState<string | null>(null);
  const [q, setQ] = React.useState('');
  const levelOf = new Map(access.map((a) => [a.profile_id, a.level]));
  const list = people
    .filter((p) => !q || p.full_name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(levelOf.has(b.id)) - Number(levelOf.has(a.id)) || a.full_name.localeCompare(b.full_name));

  async function set(profileId: string, level: string) {
    setSaving(profileId);
    try {
      const r = await fetch('/api/storage/access', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId, profileId, level: level || null }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Could not save');
      toast.success(level ? 'Access updated' : 'Access removed');
      router.refresh();
    } catch (e) { toast.error((e as Error).message); }
    finally { setSaving(null); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Who can open ${clientName}`} size="md"
        description="Viewer: preview and download. Editor: also upload, create folders, rename, move and delete. Storage admins always have full access.">
        <DialogBody className="max-h-[60vh] space-y-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a person"
            className="mb-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-navy-500 focus:ring-2 focus:ring-navy-100 focus:outline-none" />
          <ul className="divide-y divide-slate-100">
            {list.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2">
                <Avatar name={p.full_name} src={p.avatar_url} size={30} className="ring-0" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-slate-900">{p.full_name}</div>
                  <div className="truncate text-xs text-slate-500">{p.job_title ?? ''}</div>
                </div>
                <Select value={levelOf.get(p.id) ?? ''} disabled={saving === p.id} onChange={(e) => set(p.id, e.target.value)} className="w-auto" aria-label={`Access for ${p.full_name}`}>
                  <option value="">No access</option>
                  <option value="viewer">Viewer</option>
                  <option value="editor">Editor</option>
                </Select>
              </li>
            ))}
          </ul>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
