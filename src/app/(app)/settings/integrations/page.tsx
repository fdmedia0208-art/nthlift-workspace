import { CheckCircle2, CircleDashed } from 'lucide-react';
import { requirePermission } from '@/lib/session';
import { headers } from 'next/headers';
import { Card, CardHeader } from '@/components/ui/primitives';
import { ensureWorkspaceShared, googleOAuthConfigured } from '@/lib/google-drive';
import { DriveCard } from './drive-card';

export const metadata = { title: 'Integrations' };

function Status({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <li className="flex gap-3 px-5 py-3.5">
      {ok ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" /> : <CircleDashed className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />}
      <div><div className="text-sm font-medium text-slate-900">{label} <span className={ok ? 'text-emerald-700' : 'text-slate-500'}>· {ok ? 'Connected' : 'Not configured'}</span></div><p className="text-sm text-slate-500">{detail}</p></div>
    </li>
  );
}

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ drive?: string; detail?: string }> }) {
  const session = await requirePermission('settings.manage');
  const { drive, detail } = await searchParams;
  // Existing connections: switch on link sharing for the workspace folder (one-time)
  if (session.settings.drive_enabled) await ensureWorkspaceShared().catch((e) => console.error('Drive link sharing failed', e));
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('host')}`;
  return (
    <div className="space-y-5">
      <DriveCard
        keysSet={googleOAuthConfigured()} enabled={!!session.settings.drive_enabled}
        email={session.settings.drive_account_email ?? null} origin={origin} status={drive} detail={detail}
      />
      <Card>
        <CardHeader title="Integrations" description="Status is read from the server environment. Nothing is shown as connected unless its credentials are actually present." />
        <ul className="divide-y divide-slate-100">
          <Status ok label="Supabase database, auth & realtime" detail="Tasks, users, permissions and notifications are stored in PostgreSQL with row-level security." />
          <Status ok={!!process.env.SUPABASE_SERVICE_ROLE_KEY} label="User administration (service role)" detail="Needed to create, invite, deactivate and delete user accounts from Settings → Users. Set SUPABASE_SERVICE_ROLE_KEY on the server." />
          <Status ok={!!process.env.CRON_SECRET} label="Scheduled jobs endpoint" detail="/api/cron flags overdue tasks, sends 24h reminders and delivers queued emails. pg_cron in the database also runs overdue checks every 15 minutes when enabled." />
          <Status ok={!!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM} label="Email notifications (Resend)" detail={`Set RESEND_API_KEY and EMAIL_FROM, then enable email in Company settings. Currently ${session.settings.email_notifications_enabled ? 'enabled' : 'disabled'} in settings.`} />
        </ul>
      </Card>
      <Card>
        <CardHeader title="File storage" />
        <div className="space-y-2 px-5 py-4 text-sm text-slate-600">
          <p>{session.settings.drive_enabled ? <>Task uploads now go to <b>Google Drive</b> (above). Older files and Team Chat files stay in</> : <>Uploaded files go to</>} the private Supabase Storage bucket <code className="rounded bg-slate-100 px-1">task-files</code>; only people who can see a task can download its files (signed links that expire after 10 minutes).</p>
          <p>Upload limit in the app: <b>{session.settings.max_upload_mb} MB</b> per file. Supabase’s Free plan caps files at 50 MB; on Pro you can raise the global limit in Storage settings. For large videos, employees can submit Google Drive, Dropbox, OneDrive or Frame.io links instead.</p>
        </div>
      </Card>
    </div>
  );
}
