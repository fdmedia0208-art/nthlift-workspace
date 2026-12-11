'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { CheckCircle2, ExternalLink, HardDrive } from 'lucide-react';
import { Button, Card, CardHeader } from '@/components/ui/primitives';
import { ConfirmDialog } from '@/components/ui/overlays';

const MESSAGES: Record<string, [boolean, string]> = {
  connected: [true, 'Google Drive connected — new task uploads now go to your Drive.'],
  cancelled: [false, 'Google sign-in was cancelled.'],
  expired: [false, 'That sign-in link expired. Please try again.'],
  failed: [false, 'Could not connect Google Drive. Please try again.'],
  'bad-keys': [false, 'Google didn’t accept the Client secret saved in Vercel. Copy the Client secret again from Google Cloud (Clients → your client), replace GOOGLE_CLIENT_SECRET in Vercel, and tell Claude to redeploy.'],
  'api-disabled': [false, 'The Google Drive API is switched off in your Google Cloud project. Turn it on (steps in the box), wait 2 minutes, then connect again.'],
  'no-drive-permission': [false, 'Google Drive permission wasn’t given. Connect again and tick the box “See, edit, create and delete only the specific Google Drive files you use with this app”.'],
  'no-refresh-token': [false, 'Google did not give long-term access. Remove NthLift at myaccount.google.com → Security → Third-party access, then connect again.'],
  'missing-keys': [false, 'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel first (steps below).'],
  'no-service-key': [false, 'The server is missing SUPABASE_SERVICE_ROLE_KEY.'],
  denied: [false, 'Only admins can connect storage.'],
};

export function DriveCard({ keysSet, enabled, email, origin, status, detail }: {
  keysSet: boolean; enabled: boolean; email: string | null; origin: string; status?: string; detail?: string;
}) {
  const [problem, setProblem] = React.useState<string | null>(null);
  const router = useRouter();
  const [confirm, setConfirm] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!status || !MESSAGES[status]) return;
    const [ok, msg] = MESSAGES[status];
    if (ok) toast.success(msg); else { toast.error(msg); setProblem(detail ? `${msg} Google said: “${detail}”` : msg); }
    router.replace('/settings/integrations');
  }, [status, detail, router]);

  async function disconnect() {
    setBusy(true);
    const r = await fetch('/api/google/disconnect', { method: 'POST' });
    setBusy(false);
    if (!r.ok) { toast.error((await r.json().catch(() => ({}))).error ?? 'Could not disconnect'); return; }
    setConfirm(false);
    toast.success('Google Drive disconnected — new uploads go to Supabase again.');
    router.refresh();
  }

  return (
    <Card>
      <CardHeader
        title="Google Drive file storage"
        description="Task uploads (briefs, working files, final submissions) are saved in your Google Drive instead of Supabase — up to 5 GB per file. The NthLift Workspace folder is shared as “anyone with the link can view”, so the team opens files straight in Google Drive (view and download only — no editing)."
      />
      <div className="space-y-4 px-5 py-4 text-sm">
        {problem && !enabled && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-800">
            <b>Last attempt didn’t work.</b> {problem}
          </div>
        )}
        {enabled ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-emerald-50 px-4 py-3">
            <div className="flex items-center gap-2.5 text-emerald-900">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <div>
                <div className="font-semibold">Connected{email ? ` to ${email}` : ''}</div>
                <div className="text-xs text-emerald-800">Folder in Drive: <b>NthLift Workspace</b> / Client / #Task</div>
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => { window.location.href = '/api/google/connect'; }}>Reconnect</Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirm(true)}>Disconnect</Button>
            </div>
          </div>
        ) : keysSet ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-4 py-3">
            <div className="flex items-center gap-2.5 text-slate-700"><HardDrive className="h-5 w-5 text-slate-500" /> Not connected — uploads currently go to Supabase (50 MB limit).</div>
            <Button onClick={() => { window.location.href = '/api/google/connect'; }}>Connect Google Drive</Button>
          </div>
        ) : (
          <div className="rounded-lg bg-amber-50 px-4 py-3 text-amber-900">
            <b>One-time setup needed.</b> Create a free Google “app key” (steps below), add it to Vercel, then come back and press <b>Connect Google Drive</b>.
          </div>
        )}

        {!enabled && (
          <details className="rounded-lg border border-border px-4 py-3" open={!keysSet || !!problem}>
            <summary className="cursor-pointer font-medium text-slate-800">Setup steps (about 10 minutes, once)</summary>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-slate-700">
              <li>Open <a className="text-blue-700 underline" href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener noreferrer">Google Cloud Console <ExternalLink className="inline h-3 w-3" /></a> signed in as the Google account with the 2 TB Drive. Create a project called <b>NthLift</b>.</li>
              <li>Go to <b>APIs &amp; Services → Library</b>, search <b>Google Drive API</b>, press <b>Enable</b>.</li>
              <li>Go to <b>Google Auth Platform → Branding</b> (or “OAuth consent screen”): app name <b>NthLift</b>, your email for support and developer contact. Audience: <b>External</b>.</li>
              <li>Under <b>Data access</b> add the scope <code className="rounded bg-slate-100 px-1">…/auth/drive.file</code>. Under <b>Audience</b> press <b>Publish app</b> (so access doesn’t expire after 7 days).</li>
              <li>Go to <b>Clients → Create client</b>: type <b>Web application</b>. Under “Authorised redirect URIs” add:
                <code className="mt-1 block rounded bg-slate-100 px-2 py-1 text-xs break-all">{origin}/api/google/callback</code>
                (add <code className="rounded bg-slate-100 px-1 text-xs">https://team.nthlift.com/api/google/callback</code> too once that address works).</li>
              <li>Copy the <b>Client ID</b> and <b>Client secret</b>. In Vercel → nthlift-workspace → Settings → Environment Variables, add <code className="rounded bg-slate-100 px-1">GOOGLE_CLIENT_ID</code> and <code className="rounded bg-slate-100 px-1">GOOGLE_CLIENT_SECRET</code>, then redeploy.</li>
              <li>Come back here and press <b>Connect Google Drive</b>. Google will warn that the app is unverified — choose <b>Advanced → Go to NthLift</b> (it’s your own app) and allow access.</li>
            </ol>
          </details>
        )}
        <p className="text-xs text-slate-500">Files already uploaded stay where they are. Team Chat attachments still use Supabase (50 MB). Large downloads stream through the app, which uses Vercel bandwidth (100 GB/month on the free plan).</p>
      </div>
      <ConfirmDialog
        open={confirm} onOpenChange={setConfirm} title="Disconnect Google Drive?"
        description="Files already in Drive stay there, but NthLift won’t be able to open them until you connect the same Google account again. New uploads will go to Supabase (50 MB limit)."
        confirmLabel="Disconnect" danger loading={busy} onConfirm={disconnect}
      />
    </Card>
  );
}
