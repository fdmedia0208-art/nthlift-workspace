'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Avatar, Button, Card, CardHeader, Checkbox, Field, Input } from '@/components/ui/primitives';
import { changePasswordAction, updateMyProfileAction, updateNotificationPrefsAction } from '@/app/actions/misc';
import { uploadBrandingImage } from '@/lib/upload';
import { NOTIFICATION_TYPES, ROLE_LABELS } from '@/lib/constants';
import { PushSettingsCard } from '@/components/push-notifications';
import { AppearancePicker } from '@/components/theme-controls';
import type { Profile } from '@/lib/types';

export function ProfileForms({ profile, isManager, emailAllowed }: { profile: Profile; isManager: boolean; emailAllowed: boolean }) {
  const router = useRouter();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [p, setP] = React.useState({ full_name: profile.full_name, phone: profile.phone ?? '', job_title: profile.job_title ?? '', avatar_url: profile.avatar_url ?? '' });
  const [pw, setPw] = React.useState('');
  const [types, setTypes] = React.useState<Record<string, boolean>>(profile.notification_prefs?.types ?? {});
  const [email, setEmail] = React.useState(!!profile.notification_prefs?.email);
  const [busy, setBusy] = React.useState<string | null>(null);
  const visibleTypes = NOTIFICATION_TYPES.filter((t) => t.audience !== 'manager' || isManager);

  async function run(key: string, fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) {
    setBusy(key);
    const r = await fn();
    setBusy(null);
    if (!r.ok) toast.error(r.error); else { toast.success(r.message ?? 'Saved'); }
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Appearance" description="Light or dark screens. Saved on this device — it doesn’t change anything for anyone else." />
        <div className="px-5 py-4"><AppearancePicker /></div>
      </Card>
      <Card>
        <CardHeader title="Your profile" description={`${profile.email} · ${ROLE_LABELS[profile.role_id] ?? profile.role_id}`} />
        <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
          <div className="flex items-center gap-3 sm:col-span-2">
            <Avatar name={p.full_name} src={p.avatar_url || null} size={56} />
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>Change photo</Button>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setP((x) => ({ ...x, avatar_url: '' })); const url = await uploadBrandingImage(`avatars/${profile.id}`, f); setP((x) => ({ ...x, avatar_url: url })); } catch (err) { toast.error((err as Error).message); } }} />
          </div>
          <Field label="Full name"><Input value={p.full_name} onChange={(e) => setP({ ...p, full_name: e.target.value })} /></Field>
          <Field label="Job title"><Input value={p.job_title} onChange={(e) => setP({ ...p, job_title: e.target.value })} placeholder="e.g. Video Editor" /></Field>
          <Field label="WhatsApp number" hint="With country code, e.g. +971 50 123 4567. Managers use it to message you about tasks."><Input type="tel" inputMode="tel" value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} placeholder="+971 50 123 4567" /></Field>
        </div>
        <div className="flex justify-end border-t border-border px-5 py-3"><Button loading={busy === 'profile'} onClick={() => run('profile', () => updateMyProfileAction(p))}>Save profile</Button></div>
      </Card>

      <PushSettingsCard />

      <Card>
        <CardHeader title="Notifications" description="In-app notifications are always on; turn off the types you don’t need." />
        <div className="grid gap-2.5 px-5 py-4 sm:grid-cols-2">
          {visibleTypes.map((t) => (
            <Checkbox key={t.type} label={t.label} checked={types[t.type] !== false} onChange={(e) => setTypes((x) => ({ ...x, [t.type]: e.target.checked }))} />
          ))}
        </div>
        <div className="border-t border-border px-5 py-3">
          <Checkbox label="Also email me these notifications" checked={email} disabled={!emailAllowed} onChange={(e) => setEmail(e.target.checked)} />
          {!emailAllowed && <p className="mt-1 text-xs text-slate-500">Email notifications are turned off for the workspace.</p>}
        </div>
        <div className="flex justify-end border-t border-border px-5 py-3"><Button loading={busy === 'prefs'} onClick={() => run('prefs', () => updateNotificationPrefsAction({ email, types }))}>Save preferences</Button></div>
      </Card>

      <Card>
        <CardHeader title="Password" />
        <div className="flex flex-wrap items-end gap-3 px-5 py-4">
          <Field label="New password" hint="At least 8 characters" className="w-full max-w-xs"><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
          <Button variant="outline" loading={busy === 'pw'} disabled={pw.length < 8} onClick={() => run('pw', async () => { const r = await changePasswordAction(pw); if (r.ok) setPw(''); return r; })}>Update password</Button>
        </div>
      </Card>
    </div>
  );
}
