import Link from 'next/link';
import { AlertTriangle, ArrowRight, Files, FolderOpen, Folders, HardDrive, Search, Users } from 'lucide-react';
import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { driveQuota } from '@/lib/google-drive';
import { ensureClientRoots, friendlyStorageError } from '@/lib/storage';
import { formatBytes } from '@/lib/utils';
import { Card, EmptyState, Input, PageHeader } from '@/components/ui/primitives';
import { FileIcon } from '@/components/storage/file-icon';

export const metadata = { title: 'Storage' };
// the first visit creates every client's folders in Google Drive
export const maxDuration = 60;

type Stat = { client_id: string; name: string; logo_url: string | null; is_active: boolean; level: string; root_id: string | null; files: number; folders: number; bytes: number; last_modified: string | null };

/** Storage dashboard: totals + one folder card per client the person may open. */
export default async function StoragePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requireSession();
  const sp = await searchParams;
  const isAdmin = session.permissions.includes('storage.manage');

  // every client gets its folder (new clients, and existing ones the first time Storage opens)
  let driveProblem: string | null = null;
  try { await ensureClientRoots(); } catch (e) { driveProblem = friendlyStorageError(e).message; }

  const supabase = await createClient();
  const [{ data }, quota] = await Promise.all([
    supabase.rpc('storage_client_stats'),
    isAdmin ? driveQuota().catch(() => null) : Promise.resolve(null),
  ]);
  const all = ((data ?? []) as Stat[]).map((s) => ({ ...s, files: Number(s.files), folders: Number(s.folders), bytes: Number(s.bytes) }));
  const showArchived = sp.archived === '1';
  const stats = all.filter((s) => showArchived || s.is_active);
  const archivedCount = all.filter((s) => !s.is_active).length;
  const tot = stats.reduce((a, s) => ({ files: a.files + s.files, folders: a.folders + s.folders, bytes: a.bytes + s.bytes }), { files: 0, folders: 0, bytes: 0 });
  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: session.tz }) : '—');

  return (
    <div className="space-y-5">
      <PageHeader title="Storage" description="Every client’s files and folders, stored in Google Drive." />

      {driveProblem && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>{driveProblem}{isAdmin && <> <Link href="/settings/integrations" className="font-medium underline">Open Integrations</Link></>}</div>
        </div>
      )}

      <form action="/storage/search" className="relative max-w-xl">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input name="q" placeholder="Search all files and folders — name, type or client" className="h-10 pl-9" />
      </form>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Tile icon={<Users className="h-4 w-4" />} label="Clients" value={String(stats.length)} />
        <Tile icon={<Files className="h-4 w-4" />} label="Files" value={tot.files.toLocaleString()} />
        <Tile icon={<Folders className="h-4 w-4" />} label="Folders" value={tot.folders.toLocaleString()} />
        <Tile icon={<HardDrive className="h-4 w-4" />} label="Storage used" value={formatBytes(tot.bytes) || '0 B'} />
        <Tile icon={<HardDrive className="h-4 w-4" />} label="Available in Google Drive"
          value={quota ? (quota.limit ? formatBytes(Math.max(0, quota.limit - quota.usage)) : 'Unlimited') : isAdmin ? '—' : 'Admins only'}
          hint={quota?.limit ? `${formatBytes(quota.usage)} of ${formatBytes(quota.limit)} used` : undefined}
          bar={quota?.limit ? quota.usage / quota.limit : undefined} />
      </div>

      {stats.length === 0 ? (
        <Card>
          <EmptyState icon={<FolderOpen className="h-5 w-5" />}
            title={all.length ? 'No active clients' : 'You don’t have access to any client storage yet'}
            description={all.length ? 'Show archived clients to see their files.' : 'Ask an admin to give you access to the clients you work on.'} />
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {stats.map((s) => (
            <Link key={s.client_id} href={s.root_id ? `/storage/${s.client_id}` : '#'}
              className="card group block p-4 transition-shadow hover:shadow-md">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50"><FileIcon kind="folder" className="h-6 w-6" /></span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-slate-900">{s.name}</div>
                  <div className="text-xs text-slate-500">
                    {!s.is_active ? 'Archived · files kept' : s.level === 'manager' ? 'Full access' : s.level === 'editor' ? 'Editor' : 'Viewer'}
                    {!s.root_id && ' · setting up…'}
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-500" />
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-slate-50 py-2"><dt className="text-[11px] text-slate-500">Files</dt><dd className="text-sm font-semibold text-slate-900 tabular-nums">{s.files}</dd></div>
                <div className="rounded-lg bg-slate-50 py-2"><dt className="text-[11px] text-slate-500">Folders</dt><dd className="text-sm font-semibold text-slate-900 tabular-nums">{s.folders}</dd></div>
                <div className="rounded-lg bg-slate-50 py-2"><dt className="text-[11px] text-slate-500">Used</dt><dd className="text-sm font-semibold text-slate-900 tabular-nums">{formatBytes(s.bytes) || '0 B'}</dd></div>
              </dl>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                <span>Last modified {fmt(s.last_modified)}</span>
                <span className="font-medium text-navy-700 group-hover:underline">Open folder</span>
              </div>
            </Link>
          ))}
        </div>
      )}
      {archivedCount > 0 && (
        <p className="text-xs text-slate-500">
          {showArchived ? <Link href="/storage" className="underline">Hide archived clients</Link>
            : <Link href="/storage?archived=1" className="underline">Show {archivedCount} archived client{archivedCount === 1 ? '' : 's'}</Link>}
        </p>
      )}
    </div>
  );
}

function Tile({ icon, label, value, hint, bar }: { icon: React.ReactNode; label: string; value: string; hint?: string; bar?: number }) {
  return (
    <div className="card p-4">
      <div className="flex items-center gap-1.5 text-xs text-slate-500">{icon}{label}</div>
      <div className="mt-1.5 text-xl font-semibold text-slate-900 tabular-nums">{value}</div>
      {bar !== undefined && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={bar > 0.9 ? 'h-full bg-red-500' : 'h-full bg-navy-600'} style={{ width: `${Math.min(100, bar * 100)}%` }} /></div>}
      {hint && <div className="mt-1 text-[11px] text-slate-500">{hint}</div>}
    </div>
  );
}
