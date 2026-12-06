'use client';
import * as React from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import { CheckCircle2, Download, MessageCircle, MoreVertical, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { Button, Card, CardHeader } from '@/components/ui/primitives';
import { useInstall } from '@/lib/install';
import { PushSettingsCard } from './push-notifications';

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white">{n}</span>
      <span className="pt-0.5 text-sm leading-relaxed text-slate-700">{children}</span>
    </li>
  );
}

function IosSteps({ nonSafari }: { nonSafari: boolean }) {
  return (
    <ol className="space-y-3">
      {nonSafari && <Step n={0}>Open <b>nthlift-workspace.vercel.app</b> in <b>Safari</b> (not Chrome) — iPhone only installs apps from Safari.</Step>}
      <Step n={1}>Tap the <Share className="inline h-4 w-4 -translate-y-px" /> <b>Share</b> button at the bottom of Safari.</Step>
      <Step n={2}>Scroll down and tap <PlusSquare className="inline h-4 w-4 -translate-y-px" /> <b>Add to Home Screen</b>, then <b>Add</b>.</Step>
      <Step n={3}>Open <b>NthLift</b> from your home screen and sign in.</Step>
      <Step n={4}>Tap <b>Turn on</b> when it offers task alerts, and allow notifications.</Step>
    </ol>
  );
}

function AndroidManualSteps() {
  return (
    <ol className="space-y-3">
      <Step n={1}>Open <b>nthlift-workspace.vercel.app</b> in <b>Chrome</b>.</Step>
      <Step n={2}>Tap <MoreVertical className="inline h-4 w-4 -translate-y-px" /> (top right), then <b>Install app</b> or <b>Add to Home screen</b>.</Step>
      <Step n={3}>Open <b>NthLift</b> from your home screen, sign in, and turn on task alerts.</Step>
    </ol>
  );
}

function InstallLinkQr() {
  const [src, setSrc] = React.useState<string | null>(null);
  React.useEffect(() => {
    QRCode.toDataURL(`${window.location.origin}/install`, { margin: 1, width: 360, color: { dark: '#0B1F4B', light: '#FFFFFF' } })
      .then(setSrc).catch(() => setSrc(null));
  }, []);
  if (!src) return <div className="h-44 w-44 animate-pulse rounded-xl bg-slate-100" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="QR code to open NthLift on your phone" className="h-44 w-44 rounded-xl border border-slate-200" />;
}

function shareInstructions() {
  const url = `${window.location.origin}/install`;
  const text = [
    'Please install our NthLift task app on your phone (takes 30 seconds):',
    url,
    '',
    'iPhone: open the link in Safari → Share → Add to Home Screen.',
    'Android: open it in Chrome → tap Install.',
    'Then open NthLift, sign in, and turn on task alerts.',
  ].join('\n');
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** Full install page content. */
export function InstallGuide({ canShareWithTeam }: { canShareWithTeam: boolean }) {
  const { ready, platform, installed, canPrompt, iosNonSafari, promptInstall } = useInstall();
  const [busy, setBusy] = React.useState(false);

  async function install() {
    setBusy(true);
    const r = await promptInstall();
    setBusy(false);
    if (r === 'accepted') toast.success('NthLift is installed — open it from your home screen');
  }

  return (
    <div className="space-y-5">
      {ready && installed && (
        <div className="card flex items-center gap-3 border-emerald-200 bg-emerald-50 px-5 py-4">
          <CheckCircle2 className="h-6 w-6 text-emerald-600" />
          <div>
            <p className="font-semibold text-emerald-900">You’re using the installed NthLift app</p>
            <p className="text-sm text-emerald-800">Make sure task alerts are on below.</p>
          </div>
        </div>
      )}

      {ready && !installed && platform === 'ios' && (
        <Card>
          <CardHeader title="Install on this iPhone" description="Free — adds NthLift to your home screen like a normal app." />
          <div className="px-5 py-4"><IosSteps nonSafari={iosNonSafari} /></div>
        </Card>
      )}

      {ready && !installed && platform === 'android' && (
        <Card>
          <CardHeader title="Install on this phone" description="Free — adds NthLift to your home screen like a normal app." />
          <div className="space-y-4 px-5 py-4">
            {canPrompt ? (
              <Button size="lg" className="w-full sm:w-auto" loading={busy} onClick={install}><Download className="h-4 w-4" /> Install NthLift</Button>
            ) : <AndroidManualSteps />}
          </div>
        </Card>
      )}

      {ready && !installed && platform === 'desktop' && (
        <Card>
          <CardHeader title="Install on your phone" description="Scan with your phone’s camera to open NthLift there, then follow the steps on the phone." />
          <div className="flex flex-col gap-6 px-5 py-5 sm:flex-row sm:items-start">
            <InstallLinkQr />
            <div className="grid flex-1 gap-5 sm:grid-cols-2">
              <div><p className="mb-2 text-sm font-semibold text-slate-900">iPhone</p><IosSteps nonSafari={false} /></div>
              <div><p className="mb-2 text-sm font-semibold text-slate-900">Android</p><AndroidManualSteps /></div>
            </div>
          </div>
          {canPrompt && (
            <div className="border-t border-border px-5 py-3">
              <Button variant="outline" loading={busy} onClick={install}><Download className="h-4 w-4" /> Also install on this computer</Button>
            </div>
          )}
        </Card>
      )}

      {canShareWithTeam && (
        <Card>
          <CardHeader title="Get your team set up" description="Send everyone the install link with short instructions." />
          <div className="flex flex-wrap gap-2 px-5 py-4">
            <Button variant="success" onClick={() => window.open(shareInstructions(), '_blank', 'noopener,noreferrer')}>
              <MessageCircle className="h-4 w-4" /> Send install link on WhatsApp
            </Button>
            <Button variant="outline" onClick={async () => { await navigator.clipboard.writeText(`${window.location.origin}/install`); toast.success('Install link copied'); }}>Copy link</Button>
          </div>
        </Card>
      )}

      {ready && (installed || platform === 'desktop') && (
        <PushSettingsCard footnote="Turn it on separately on each phone or computer you use. Choose which alerts you get in Settings → Profile & notifications." />
      )}
    </div>
  );
}

/** Dismissible banner on phones that are using NthLift in the browser (not installed). */
export function InstallPrompt() {
  const { ready, platform, installed } = useInstall();
  const [hidden, setHidden] = React.useState(true);
  React.useEffect(() => {
    try {
      const until = Number(localStorage.getItem('nthlift-install-prompt') ?? 0);
      setHidden(Date.now() < until);
    } catch { setHidden(false); }
  }, []);
  if (!ready || installed || hidden || platform === 'desktop') return null;
  const dismiss = () => { setHidden(true); try { localStorage.setItem('nthlift-install-prompt', String(Date.now() + 7 * 86400e3)); } catch { /* ignore */ } };
  return (
    <div className="card flex items-center gap-3 border-navy-200 bg-navy-50/60 px-4 py-3">
      <Smartphone className="h-5 w-5 shrink-0 text-navy-700" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-navy-900">Install NthLift on this phone</p>
        <p className="text-sm text-slate-600">Home-screen app with instant task alerts. Free, 30 seconds.</p>
      </div>
      <Link href="/install" className="inline-flex h-8 items-center rounded-lg bg-navy-900 px-3 text-[13px] font-medium text-white">Install</Link>
      <button onClick={dismiss} className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700" aria-label="Dismiss"><X className="h-4 w-4" /></button>
    </div>
  );
}
