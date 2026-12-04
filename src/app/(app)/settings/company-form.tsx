'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ImagePlus, Trash2 } from 'lucide-react';
import { Button, Card, CardHeader, Checkbox, Field, Input, Select } from '@/components/ui/primitives';
import { ConfirmDialog } from '@/components/ui/overlays';
import { purgeDemoDataAction, saveCompanySettingsAction } from '@/app/actions/settings';
import { uploadBrandingImage } from '@/lib/upload';
import { PRIORITIES, PRIORITY_META, STATUSES, STATUS_META } from '@/lib/constants';
import type { CompanySettings } from '@/lib/types';

export function CompanySettingsForm({ settings, demoTasks }: { settings: CompanySettings; demoTasks: number }) {
  const router = useRouter();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [s, setS] = React.useState(settings);
  const [busy, setBusy] = React.useState(false);
  const [purgeOpen, setPurgeOpen] = React.useState(false);
  const zones = React.useMemo(() => { try { return Intl.supportedValuesOf('timeZone'); } catch { return [settings.timezone]; } }, [settings.timezone]);
  const set = (p: Partial<CompanySettings>) => setS((x) => ({ ...x, ...p }));

  async function save() {
    setBusy(true);
    const r = await saveCompanySettingsAction({
      company_name: s.company_name, logo_url: s.logo_url ?? '', primary_color: s.primary_color, accent_color: s.accent_color,
      timezone: s.timezone, auto_complete_on_approval: s.auto_complete_on_approval, email_notifications_enabled: s.email_notifications_enabled,
      default_weekly_capacity_hours: Number(s.default_weekly_capacity_hours), max_upload_mb: Number(s.max_upload_mb),
      status_labels: s.status_labels as Record<string, string>, priority_labels: s.priority_labels as Record<string, string>,
    });
    setBusy(false);
    if (!r.ok) toast.error(r.error); else { toast.success('Settings saved'); router.refresh(); }
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Company" />
        <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
          <div className="flex items-end gap-3 sm:col-span-2">
            <button onClick={() => fileRef.current?.click()} className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-slate-300 hover:border-navy-400" aria-label="Upload logo">
              {s.logo_url ? <img src={s.logo_url} alt="" className="h-full w-full object-contain" /> : <ImagePlus className="h-5 w-5 text-slate-400" />} {/* eslint-disable-line @next/next/no-img-element */}
            </button>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { set({ logo_url: await uploadBrandingImage('company', f) }); } catch (err) { toast.error((err as Error).message); } }} />
            {s.logo_url && <Button variant="ghost" size="sm" onClick={() => set({ logo_url: null })}><Trash2 className="h-4 w-4" /> Remove logo</Button>}
          </div>
          <Field label="Company name"><Input value={s.company_name} onChange={(e) => set({ company_name: e.target.value })} /></Field>
          <Field label="Timezone" hint="Deadlines, ‘today’ and reports use this timezone">
            <Select value={s.timezone} onChange={(e) => set({ timezone: e.target.value })}>{zones.map((z) => <option key={z} value={z}>{z}</option>)}</Select>
          </Field>
          <Field label="Brand color (sidebar)">
            <div className="flex gap-2"><input type="color" value={s.primary_color} onChange={(e) => set({ primary_color: e.target.value })} className="h-9 w-12 cursor-pointer rounded border border-slate-300" /><Input value={s.primary_color} onChange={(e) => set({ primary_color: e.target.value })} /></div>
          </Field>
          <Field label="Accent color">
            <div className="flex gap-2"><input type="color" value={s.accent_color} onChange={(e) => set({ accent_color: e.target.value })} className="h-9 w-12 cursor-pointer rounded border border-slate-300" /><Input value={s.accent_color} onChange={(e) => set({ accent_color: e.target.value })} /></div>
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader title="Workflow" />
        <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
          <Checkbox className="sm:col-span-2" label="Mark tasks as Completed automatically when a manager approves the final version" checked={s.auto_complete_on_approval} onChange={(e) => set({ auto_complete_on_approval: e.target.checked })} />
          <Field label="Default weekly capacity (hours)" hint="Used for workload when a person has no own capacity set"><Input type="number" min={1} max={168} value={s.default_weekly_capacity_hours} onChange={(e) => set({ default_weekly_capacity_hours: Number(e.target.value) })} /></Field>
          <Field label="Max upload size (MB)" hint="Must not exceed the Supabase bucket / plan limit"><Input type="number" min={1} value={s.max_upload_mb} onChange={(e) => set({ max_upload_mb: Number(e.target.value) })} /></Field>
        </div>
        <div className="border-t border-border px-5 py-4">
          <h4 className="mb-1 text-sm font-semibold">Workflow status labels</h4>
          <p className="mb-3 text-xs text-slate-500">Rename how statuses appear. The workflow steps and approval rules themselves are fixed so that review and approval stay secure.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {STATUSES.map((st) => (
              <Field key={st} label={STATUS_META[st].label}><Input placeholder={STATUS_META[st].label} value={s.status_labels[st] ?? ''} onChange={(e) => set({ status_labels: { ...s.status_labels, [st]: e.target.value } })} /></Field>
            ))}
          </div>
          <h4 className="mt-5 mb-3 text-sm font-semibold">Priority labels</h4>
          <div className="grid gap-3 sm:grid-cols-4">
            {PRIORITIES.map((p) => (
              <Field key={p} label={PRIORITY_META[p].label}><Input placeholder={PRIORITY_META[p].label} value={s.priority_labels[p] ?? ''} onChange={(e) => set({ priority_labels: { ...s.priority_labels, [p]: e.target.value } })} /></Field>
            ))}
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Notifications" />
        <div className="space-y-2 px-5 py-4">
          <Checkbox label="Allow email notifications (people still choose per type in their profile)" checked={s.email_notifications_enabled} onChange={(e) => set({ email_notifications_enabled: e.target.checked })} />
          <p className="text-xs text-slate-500">Email delivery needs RESEND_API_KEY and EMAIL_FROM on the server — see Integrations. In-app notifications always work.</p>
        </div>
      </Card>

      <div className="flex justify-end"><Button onClick={save} loading={busy}>Save settings</Button></div>

      <Card className="border-red-200">
        <CardHeader title="Demo data" description="Sample clients, tasks and users created by the seed script are flagged as demo." />
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p className="text-sm text-slate-600">{demoTasks ? `${demoTasks} demo task${demoTasks > 1 ? 's' : ''} in the workspace.` : 'No demo tasks in the workspace.'}</p>
          <Button variant="danger" onClick={() => setPurgeOpen(true)}><Trash2 className="h-4 w-4" /> Remove all demo data</Button>
        </div>
      </Card>
      <ConfirmDialog open={purgeOpen} onOpenChange={setPurgeOpen} danger title="Remove all demo data?" confirmLabel="Remove demo data" loading={busy}
        description="Deletes demo clients, their tasks, and demo user accounts. Your real data is not touched."
        onConfirm={async () => { setBusy(true); const r = await purgeDemoDataAction(); setBusy(false); setPurgeOpen(false); if (!r.ok) toast.error(r.error); else { toast.success(r.message); router.refresh(); } }} />
    </div>
  );
}
