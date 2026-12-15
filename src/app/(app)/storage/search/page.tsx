import Link from 'next/link';
import { ChevronRight, Search } from 'lucide-react';
import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { formatBytes } from '@/lib/utils';
import { Button, Card, EmptyState, Input, PageHeader, Select } from '@/components/ui/primitives';
import { FileIcon, KIND_LABEL, fileKind } from '@/components/storage/file-icon';

export const metadata = { title: 'Search storage' };

// file type filter → PostgREST "or" conditions on mime type / extension
const TYPES: Record<string, { label: string; or: string }> = {
  image: { label: 'Images', or: 'mime_type.like.image/*' },
  video: { label: 'Videos', or: 'mime_type.like.video/*' },
  audio: { label: 'Audio', or: 'mime_type.like.audio/*' },
  pdf: { label: 'PDFs', or: 'mime_type.eq.application/pdf' },
  doc: { label: 'Documents (Word)', or: 'name.ilike.*.doc,name.ilike.*.docx,name.ilike.*.odt,name.ilike.*.rtf' },
  sheet: { label: 'Spreadsheets', or: 'name.ilike.*.xls,name.ilike.*.xlsx,name.ilike.*.csv,name.ilike.*.ods' },
  slides: { label: 'Presentations', or: 'name.ilike.*.ppt,name.ilike.*.pptx,name.ilike.*.key' },
  zip: { label: 'ZIP / archives', or: 'name.ilike.*.zip,name.ilike.*.rar,name.ilike.*.7z' },
  design: { label: 'Design files', or: 'name.ilike.*.psd,name.ilike.*.ai,name.ilike.*.fig,name.ilike.*.indd,name.ilike.*.eps' },
};

type Row = { id: string; client_id: string; folder_id: string; name: string; mime_type: string | null; size_bytes: number | null; modified_at: string; created_at: string; uploader: { full_name: string } | null };

/** Search every client the person can open, with filters. */
export default async function StorageSearchPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requireSession();
  const sp = await searchParams;
  const supabase = await createClient();
  const q = (sp.q ?? '').trim().slice(0, 100);
  // characters that would break a PostgREST filter are treated as spaces
  const like = `%${q.replace(/[,()"'\\]/g, ' ').replace(/[%_]/g, (m) => `\\${m}`)}%`;
  const day = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
  const next = (s: string) => new Date(new Date(`${s}T00:00:00Z`).getTime() + 86400e3).toISOString();

  const [{ data: clients }, { data: people }] = await Promise.all([
    supabase.rpc('storage_client_stats'),
    supabase.from('profiles').select('id, full_name').order('full_name'),
  ]);
  const clientList = (clients ?? []) as { client_id: string; name: string }[];
  const clientName = new Map(clientList.map((c) => [c.client_id, c.name]));

  // a client's name matches → everything in that client counts as a match
  const nameMatchedClients = q ? clientList.filter((c) => c.name.toLowerCase().includes(q.toLowerCase())).map((c) => c.client_id) : [];
  const filtered = !!(q || sp.client || sp.type || sp.by || sp.from || sp.to || sp.mfrom || sp.mto);

  let rows: Row[] = [];
  let folders: { id: string; client_id: string; parent_id: string | null; name: string; is_root: boolean }[] = [];
  if (filtered) {
    let fq = supabase.from('storage_files')
      .select('id, client_id, folder_id, name, mime_type, size_bytes, modified_at, created_at, uploader:profiles!storage_files_uploaded_by_fkey(full_name)')
      .order('modified_at', { ascending: false }).limit(300);
    if (q) fq = nameMatchedClients.length ? fq.or(`name.ilike.${like},client_id.in.(${nameMatchedClients.join(',')})`) : fq.ilike('name', like);
    if (sp.client) fq = fq.eq('client_id', sp.client);
    if (sp.type && TYPES[sp.type]) fq = fq.or(TYPES[sp.type].or);
    if (sp.by) fq = fq.eq('uploaded_by', sp.by);
    if (day(sp.from)) fq = fq.gte('created_at', `${sp.from}T00:00:00Z`);
    if (day(sp.to)) fq = fq.lt('created_at', next(sp.to!));
    if (day(sp.mfrom)) fq = fq.gte('modified_at', `${sp.mfrom}T00:00:00Z`);
    if (day(sp.mto)) fq = fq.lt('modified_at', next(sp.mto!));
    const { data } = await fq;
    rows = (data ?? []) as unknown as Row[];
    const ids = [...new Set([...rows.map((r) => r.client_id), ...(sp.client ? [sp.client] : []), ...(q && !sp.type && !sp.by ? clientList.map((c) => c.client_id) : [])])];
    if (ids.length) {
      const { data: fs } = await supabase.from('storage_folders').select('id, client_id, parent_id, name, is_root').in('client_id', ids);
      folders = (fs ?? []) as typeof folders;
    }
  }
  const byId = new Map(folders.map((f) => [f.id, f]));
  const pathOf = (id: string) => {
    const parts: string[] = [];
    for (let f = byId.get(id), i = 0; f && i < 64; f = f.parent_id ? byId.get(f.parent_id) : undefined, i++) parts.unshift(f.is_root ? clientName.get(f.client_id) ?? '' : f.name);
    return parts.join(' / ');
  };
  const folderHits = q && !sp.type && !sp.by && !sp.from && !sp.to
    ? folders.filter((f) => !f.is_root && f.name.toLowerCase().includes(q.toLowerCase()) && (!sp.client || f.client_id === sp.client)).slice(0, 50)
    : [];
  const fmt = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: session.tz });

  return (
    <div className="space-y-4">
      <PageHeader title="Search storage" description="Files and folders across every client you can open." />
      <form className="card space-y-3 p-4" action="/storage/search">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input name="q" defaultValue={q} placeholder="File or folder name, or client name" className="h-10 pl-9" autoFocus={!q} />
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
          <Select name="client" defaultValue={sp.client ?? ''} aria-label="Client">
            <option value="">All clients</option>
            {clientList.map((c) => <option key={c.client_id} value={c.client_id}>{c.name}</option>)}
          </Select>
          <Select name="type" defaultValue={sp.type ?? ''} aria-label="File type">
            <option value="">Any file type</option>
            {Object.entries(TYPES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
          </Select>
          <Select name="by" defaultValue={sp.by ?? ''} aria-label="Uploaded by">
            <option value="">Uploaded by anyone</option>
            {((people ?? []) as { id: string; full_name: string }[]).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </Select>
          <label className="flex items-center gap-1.5 text-xs text-slate-500">Uploaded<input type="date" name="from" defaultValue={sp.from ?? ''} className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800" /></label>
          <label className="flex items-center gap-1.5 text-xs text-slate-500">to<input type="date" name="to" defaultValue={sp.to ?? ''} className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800" /></label>
          <label className="flex items-center gap-1.5 text-xs text-slate-500">Modified after<input type="date" name="mfrom" defaultValue={sp.mfrom ?? ''} className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800" /></label>
        </div>
        <div className="flex items-center gap-2">
          <Button type="submit" size="sm"><Search className="h-4 w-4" /> Search</Button>
          {filtered && <Link href="/storage/search" className="text-sm text-slate-500 hover:text-slate-800">Clear</Link>}
          <Link href="/storage" className="ml-auto text-sm text-navy-700 hover:underline">Back to Storage</Link>
        </div>
      </form>

      {!filtered ? null : rows.length + folderHits.length === 0 ? (
        <Card><EmptyState icon={<Search className="h-5 w-5" />} title="Nothing found" description="Try fewer words or remove a filter." /></Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 px-4 py-2.5 text-xs text-slate-500">
            {folderHits.length ? `${folderHits.length} folder${folderHits.length === 1 ? '' : 's'} · ` : ''}{rows.length}{rows.length === 300 ? '+' : ''} file{rows.length === 1 ? '' : 's'}
          </div>
          <ul className="divide-y divide-slate-100">
            {folderHits.map((f) => (
              <li key={f.id}>
                <Link href={`/storage/${f.client_id}?f=${f.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                  <FileIcon kind="folder" className="shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-slate-900">{f.name}</div>
                    <div className="truncate text-xs text-slate-500">{pathOf(f.parent_id ?? f.id)}</div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                </Link>
              </li>
            ))}
            {rows.map((r) => {
              const kind = fileKind(r.name, r.mime_type);
              return (
                <li key={r.id}>
                  <Link href={`/storage/${r.client_id}?f=${r.folder_id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                    <FileIcon kind={kind} className="shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-slate-900">{r.name}</div>
                      <div className="truncate text-xs text-slate-500">
                        <span className="font-medium text-slate-600">{clientName.get(r.client_id)}</span> · {pathOf(r.folder_id)}
                      </div>
                    </div>
                    <div className="hidden shrink-0 text-right text-xs text-slate-500 sm:block">
                      <div>{KIND_LABEL[kind]} · {formatBytes(r.size_bytes)}</div>
                      <div>{r.uploader?.full_name ? `${r.uploader.full_name} · ` : ''}{fmt(r.modified_at)}</div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
