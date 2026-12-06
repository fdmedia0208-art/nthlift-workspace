'use client';
import * as React from 'react';
import { toast } from 'sonner';
import { BellRing, BellOff, Share, PlusSquare, Smartphone, X } from 'lucide-react';
import { Button, Card, CardHeader } from '@/components/ui/primitives';
import { registerPushAction, sendTestPushAction, unregisterPushAction } from '@/app/actions/misc';
import { currentSubscription, pushSupport, subscribeThisDevice, unsubscribeThisDevice, type PushSupport } from '@/lib/push-client';
import { detectPlatform, isStandalone } from '@/lib/install';

function useDevicePush() {
  const [support, setSupport] = React.useState<PushSupport | null>(null);
  const [enabled, setEnabled] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    const s = pushSupport();
    setSupport(s);
    if (s === 'supported') {
      currentSubscription().then((sub) => setEnabled(!!sub && Notification.permission === 'granted')).catch(() => undefined);
    }
  }, []);

  const enable = React.useCallback(async () => {
    setBusy(true);
    try {
      const sub = await subscribeThisDevice();
      const r = await registerPushAction(sub, navigator.userAgent);
      if (!r.ok) throw new Error(r.error);
      setEnabled(true);
      toast.success('Notifications are on for this device');
      const t = await sendTestPushAction();
      if (!t.ok) toast.message('Enabled — but the test notification could not be sent yet', { description: t.error });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  const disable = React.useCallback(async () => {
    setBusy(true);
    try {
      const endpoint = await unsubscribeThisDevice();
      if (endpoint) await unregisterPushAction(endpoint);
      setEnabled(false);
      toast.success('Notifications turned off on this device');
    } finally {
      setBusy(false);
    }
  }, []);

  return { support, enabled, busy, enable, disable };
}

function IosInstallSteps() {
  return (
    <ol className="space-y-2 text-sm text-slate-700">
      <li className="flex gap-2"><span className="font-semibold">1.</span><span>Open this site in <b>Safari</b>.</span></li>
      <li className="flex gap-2"><span className="font-semibold">2.</span><span>Tap <Share className="inline h-4 w-4 -translate-y-px" /> <b>Share</b>, then <PlusSquare className="inline h-4 w-4 -translate-y-px" /> <b>Add to Home Screen</b>.</span></li>
      <li className="flex gap-2"><span className="font-semibold">3.</span><span>Open <b>NthLift</b> from your home screen, sign in, and come back here to turn notifications on.</span></li>
    </ol>
  );
}

/** Settings card: enable / disable / test on the current device. */
export function PushSettingsCard({ footnote = 'Turn it on separately on each phone or computer you use. Choose which alerts you get under Notifications above.' }: { footnote?: string }) {
  const { support, enabled, busy, enable, disable } = useDevicePush();
  const [testing, setTesting] = React.useState(false);
  return (
    <Card>
      <CardHeader title={<span className="inline-flex items-center gap-2"><Smartphone className="h-4 w-4 text-slate-400" /> Phone & desktop notifications</span>}
        description="Pop-up alerts on this device when a task is assigned, changed, reviewed or approved. Free — no app store needed." />
      <div className="space-y-3 px-5 py-4">
        {support === null && <p className="text-sm text-slate-500">Checking this device…</p>}
        {support === 'unsupported' && <p className="text-sm text-slate-600">This browser can’t show notifications. On Android use Chrome; on iPhone add NthLift to the Home Screen first.</p>}
        {support === 'ios-needs-install' && (
          <div className="rounded-lg bg-navy-50 p-3">
            <p className="mb-2 text-sm font-medium text-navy-900">On iPhone, notifications work once NthLift is on your Home Screen:</p>
            <IosInstallSteps />
          </div>
        )}
        {support === 'supported' && (
          <div className="flex flex-wrap items-center gap-2">
            {enabled ? (
              <>
                <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700"><BellRing className="h-4 w-4" /> On for this device</span>
                <Button size="sm" variant="outline" loading={testing} onClick={async () => { setTesting(true); const r = await sendTestPushAction(); setTesting(false); if (r.ok) toast.success(r.message); else toast.error(r.error); }}>Send test</Button>
                <Button size="sm" variant="ghost" loading={busy} onClick={disable}><BellOff className="h-4 w-4" /> Turn off</Button>
              </>
            ) : (
              <Button loading={busy} onClick={enable}><BellRing className="h-4 w-4" /> Turn on notifications for this device</Button>
            )}
          </div>
        )}
        <p className="text-xs text-slate-500">{footnote}</p>
      </div>
    </Card>
  );
}

/** Small dismissible banner on the dashboard until the device is set up. */
export function PushPrompt() {
  const { support, enabled, busy, enable } = useDevicePush();
  const [hidden, setHidden] = React.useState(true);
  React.useEffect(() => {
    try { setHidden(localStorage.getItem('nthlift-push-prompt') === 'dismissed'); } catch { setHidden(false); }
  }, []);
  if (hidden || enabled || support === null || support === 'unsupported' || support === 'ios-needs-install') return null;
  if (detectPlatform() !== 'desktop' && !isStandalone()) return null; // phones: install the app first
  const dismiss = () => { setHidden(true); try { localStorage.setItem('nthlift-push-prompt', 'dismissed'); } catch { /* ignore */ } };
  return (
    <div className="card flex flex-wrap items-start gap-3 border-navy-200 bg-navy-50/60 px-4 py-3">
      <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-navy-700" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-navy-900">Turn on task alerts</p>
        <p className="text-sm text-slate-600">A pop-up the moment a task is assigned to you.</p>
      </div>
      <Button size="sm" loading={busy} onClick={enable}>Turn on</Button>
      <button onClick={dismiss} className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700" aria-label="Dismiss"><X className="h-4 w-4" /></button>
    </div>
  );
}
