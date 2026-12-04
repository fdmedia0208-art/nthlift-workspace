'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ImagePlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button, Checkbox, Field, Input, Select, Textarea } from '@/components/ui/primitives';
import { ConfirmDialog, Dialog, DialogBody, DialogContent, DialogFooter } from '@/components/ui/overlays';
import { useApp } from '@/components/shell/app-context';
import { deleteClientAction, saveClientAction, type ClientInput } from '@/app/actions/misc';
import { uploadBrandingImage } from '@/lib/upload';
import type { Client } from '@/lib/types';

const EMPTY: ClientInput = {
  name: '', logo_url: '', contact_person: '', email: '', phone: '', website: '', description: '', account_manager_id: '',
  brand_guidelines: '', brand_guidelines_url: '', reference_folder_url: '', notes: '', is_active: true,
};

export function ClientFormButton({ client }: { client?: Client }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      {client
        ? <Button variant="outline" onClick={() => setOpen(true)}><Pencil className="h-4 w-4" /> Edit client</Button>
        : <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> Add client</Button>}
      {open && <ClientFormDialog client={client} onClose={() => setOpen(false)} />}
    </>
  );
}

function ClientFormDialog({ client, onClose }: { client?: Client; onClose: () => void }) {
  const router = useRouter();
  const { lookups } = useApp();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [form, setForm] = React.useState<ClientInput>(() => client ? Object.fromEntries(Object.entries({ ...EMPTY, ...client }).map(([k, v]) => [k, v ?? ''])) as ClientInput : EMPTY);
  const [busy, setBusy] = React.useState(false);
  const [confirmDel, setConfirmDel] = React.useState(false);
  const set = (p: Partial<ClientInput>) => setForm((f) => ({ ...f, ...p }));
  const str = (k: keyof ClientInput) => (form[k] as string | null | undefined) ?? '';

  async function save() {
    setBusy(true);
    const r = await saveClientAction(client?.id ?? null, {
      ...form,
      website: str('website') && !/^https?:\/\//.test(str('website')) ? `https://${str('website')}` : str('website'),
    });
    setBusy(false);
    if (!r.ok) { toast.error(r.error); return; }
    toast.success(r.message ?? 'Saved');
    onClose();
    if (!client && r.data) router.push(`/clients/${r.data.id}`); else router.refresh();
  }

  async function onLogo(f?: File) {
    if (!f) return;
    try { set({ logo_url: await uploadBrandingImage('clients', f) }); } catch (e) { toast.error((e as Error).message); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={client ? 'Edit client' : 'Add client'} size="lg">
        <DialogBody className="space-y-4">
          <div className="flex items-center gap-4">
            <button type="button" onClick={() => fileRef.current?.click()} className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-slate-300 hover:border-navy-400" aria-label="Upload logo">
              {str('logo_url') ? <img src={str('logo_url')} alt="" className="h-full w-full object-contain" /> : <ImagePlus className="h-5 w-5 text-slate-400" />} {/* eslint-disable-line @next/next/no-img-element */}
            </button>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden onChange={(e) => onLogo(e.target.files?.[0])} />
            <Field label="Client / company name" required className="flex-1"><Input autoFocus value={str('name')} onChange={(e) => set({ name: e.target.value })} /></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Contact person"><Input value={str('contact_person')} onChange={(e) => set({ contact_person: e.target.value })} /></Field>
            <Field label="Account manager">
              <Select value={str('account_manager_id')} onChange={(e) => set({ account_manager_id: e.target.value })}>
                <option value="">—</option>
                {lookups?.people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </Select>
            </Field>
            <Field label="Email"><Input type="email" value={str('email')} onChange={(e) => set({ email: e.target.value })} /></Field>
            <Field label="Phone"><Input value={str('phone')} onChange={(e) => set({ phone: e.target.value })} /></Field>
            <Field label="Website" className="sm:col-span-2"><Input value={str('website')} onChange={(e) => set({ website: e.target.value })} placeholder="https://" /></Field>
          </div>
          <Field label="Project description"><Textarea rows={3} value={str('description')} onChange={(e) => set({ description: e.target.value })} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Brand guidelines link"><Input type="url" value={str('brand_guidelines_url')} onChange={(e) => set({ brand_guidelines_url: e.target.value })} placeholder="https://" /></Field>
            <Field label="Reference folder link"><Input type="url" value={str('reference_folder_url')} onChange={(e) => set({ reference_folder_url: e.target.value })} placeholder="Google Drive / Dropbox" /></Field>
          </div>
          <Field label="Brand guidelines (summary)" hint="Fonts, colors, tone, do’s and don’ts"><Textarea rows={3} value={str('brand_guidelines')} onChange={(e) => set({ brand_guidelines: e.target.value })} /></Field>
          <Field label="Notes"><Textarea rows={2} value={str('notes')} onChange={(e) => set({ notes: e.target.value })} /></Field>
          {client && <Checkbox label="Active client" checked={!!form.is_active} onChange={(e) => set({ is_active: e.target.checked })} />}
        </DialogBody>
        <DialogFooter>
          {client && <Button variant="ghost" className="mr-auto text-red-600" onClick={() => setConfirmDel(true)}><Trash2 className="h-4 w-4" /> Delete</Button>}
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={busy}>{client ? 'Save' : 'Create client'}</Button>
        </DialogFooter>
      </DialogContent>
      {client && (
        <ConfirmDialog open={confirmDel} onOpenChange={setConfirmDel} danger title={`Delete ${client.name}?`} confirmLabel="Delete"
          description="Clients with task history are archived instead so reports stay accurate."
          onConfirm={async () => { const r = await deleteClientAction(client.id); if (!r.ok) toast.error(r.error); else { toast.success(r.message); router.push('/clients'); } }} />
      )}
    </Dialog>
  );
}
