'use client';
import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowDownAZ, ChevronRight, Copy, Download, Eye, FolderInput, FolderPlus, LayoutGrid, List, Loader2, MoreVertical,
  Pencil, RefreshCw, Search, ShieldCheck, Trash2, Upload, X,
} from 'lucide-react';
import { Button, EmptyState, Input, Select } from '@/components/ui/primitives';
import {
  ConfirmDialog, Dialog, DialogBody, DialogContent, DialogFooter, DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/overlays';
import { cn, formatBytes } from '@/lib/utils';
import { FileIcon, KIND_LABEL, fileKind, type FileKind } from './file-icon';
import { useUploads } from './uploads';
import { AccessDialog, type AccessPerson } from './access-dialog';

export type SFolder = { id: string; parent_id: string | null; name: string; updated_at: string; is_root: boolean };
export type SFile = { id: string; folder_id: string; name: string; mime_type: string | null; size_bytes: number | null; modified_at: string; created_at: string; uploader: string | null; path?: string };
type Level = 'viewer' | 'editor' | 'manager';
type Item = ({ kind: 'folder' } & SFolder) | ({ kind: 'file' } & SFile);

async function call(method: string, url: string, body: unknown) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong. Please try again.');
  return j.data;
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
const fmtDateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function FileManager({ client, level, folder, crumbs, allFolders, subfolders, files, searchQuery, syncedAt, access, people }: {
  client: { id: string; name: string; is_active: boolean };
  level: Level;
  folder: { id: string; name: string; is_root: boolean };
  crumbs: { id: string; name: string }[];
  allFolders: SFolder[];
  subfolders: SFolder[];
  files: SFile[];
  searchQuery: string;
  syncedAt: string | null;
  access: AccessPerson[];
  people: { id: string; full_name: string; avatar_url: string | null; job_title: string | null }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { add } = useUploads();
  const canEdit = level !== 'viewer';
  const fileInput = React.useRef<HTMLInputElement>(null);

  const [view, setView] = React.useState<'grid' | 'list'>('list');
  React.useEffect(() => { try { const v = localStorage.getItem('nthlift-storage-view'); if (v === 'grid' || v === 'list') setView(v); } catch {} }, []);
  const changeView = (v: 'grid' | 'list') => { setView(v); try { localStorage.setItem('nthlift-storage-view', v); } catch {} };

  const sort = params.get('sort') ?? 'name';
  const dir = params.get('dir') === 'desc' ? -1 : 1;
  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(params.toString());
    if (v) p.set(k, v); else p.delete(k);
    router.replace(`${pathname}?${p}`, { scroll: false });
  };
  const href = (folderId: string) => `/storage/${client.id}?f=${folderId}`;

  // ---- sync with Google Drive (automatic when the folder hasn't been checked for 2 minutes)
  const [syncing, setSyncing] = React.useState(false);
  const sync = React.useCallback(async (quiet: boolean) => {
    setSyncing(true);
    try {
      const d = await call('POST', '/api/storage/sync', { folderId: folder.id });
      if (d?.changed) { router.refresh(); if (!quiet) toast.success(`Updated ${d.changed} item${d.changed === 1 ? '' : 's'} from Google Drive`); }
      else if (!quiet) toast.success('Up to date with Google Drive');
    } catch (e) { if (!quiet) toast.error((e as Error).message); }
    finally { setSyncing(false); }
  }, [folder.id, router]);
  React.useEffect(() => {
    if (searchQuery) return;
    if (!syncedAt || Date.now() - new Date(syncedAt).getTime() > 120_000) void sync(true);
  }, [folder.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- items, sorted (folders always first)
  const items: Item[] = React.useMemo(() => {
    const cmp = (a: Item, b: Item) => {
      let r = 0;
      if (sort === 'modified') r = (a.kind === 'file' ? a.modified_at : a.updated_at).localeCompare(b.kind === 'file' ? b.modified_at : b.updated_at);
      else if (sort === 'size') r = (a.kind === 'file' ? a.size_bytes ?? 0 : 0) - (b.kind === 'file' ? b.size_bytes ?? 0 : 0);
      else if (sort === 'type') r = (a.kind === 'file' ? KIND_LABEL[fileKind(a.name, a.mime_type)] : '').localeCompare(b.kind === 'file' ? KIND_LABEL[fileKind(b.name, b.mime_type)] : '');
      if (r === 0) r = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      return r * dir;
    };
    return [
      ...subfolders.map((f) => ({ kind: 'folder' as const, ...f })).sort(cmp),
      ...files.map((f) => ({ kind: 'file' as const, ...f })).sort(cmp),
    ];
  }, [subfolders, files, sort, dir]);

  // ---- dialogs
  const [newFolder, setNewFolder] = React.useState(false);
  const [renaming, setRenaming] = React.useState<Item | null>(null);
  const [moving, setMoving] = React.useState<{ item: Item; copy: boolean } | null>(null);
  const [deleting, setDeleting] = React.useState<Item | null>(null);
  const [preview, setPreview] = React.useState<SFile | null>(null);
  const [accessOpen, setAccessOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try { await fn(); toast.success(ok); router.refresh(); return true; }
    catch (e) { toast.error((e as Error).message); return false; }
    finally { setBusy(false); }
  }

  // ---- drag & drop upload (onto the page = this folder; onto a folder tile = that folder)
  const [dragging, setDragging] = React.useState(false);
  const [dropTarget, setDropTarget] = React.useState<string | null>(null);
  const depth = React.useRef(0);
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const dropFiles = (e: React.DragEvent, folderId: string, folderName: string) => {
    e.preventDefault(); e.stopPropagation();
    depth.current = 0; setDragging(false); setDropTarget(null);
    if (!canEdit) return;
    const list = Array.from(e.dataTransfer.files).filter((f) => f.size > 0 || f.type);
    if (!list.length) { toast.message('Folders can’t be dropped — open the folder and drop its files, or create the folder first.'); return; }
    add(list, folderId, folderName);
  };

  const download = (f: SFile) => { window.location.href = `/api/storage/files/${f.id}?download=1`; };
  const open = (it: Item) => (it.kind === 'folder' ? router.push(href(it.id)) : setPreview(it));

  function Menu({ it }: { it: Item }) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" onClick={(e) => e.stopPropagation()} className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={`Actions for ${it.name}`}>
            <MoreVertical className="h-4 w-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent onClick={(e) => e.stopPropagation()}>
          <DropdownMenuItem onSelect={() => open(it)}>{it.kind === 'folder' ? <><FolderInput className="h-4 w-4" /> Open</> : <><Eye className="h-4 w-4" /> Preview</>}</DropdownMenuItem>
          {it.kind === 'file' && <DropdownMenuItem onSelect={() => download(it)}><Download className="h-4 w-4" /> Download</DropdownMenuItem>}
          {canEdit && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setRenaming(it)}><Pencil className="h-4 w-4" /> Rename</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setMoving({ item: it, copy: false })}><FolderInput className="h-4 w-4" /> Move to…</DropdownMenuItem>
              {it.kind === 'file' && <DropdownMenuItem onSelect={() => setMoving({ item: it, copy: true })}><Copy className="h-4 w-4" /> Make a copy in…</DropdownMenuItem>}
              <DropdownMenuSeparator />
              <DropdownMenuItem danger onSelect={() => setDeleting(it)}><Trash2 className="h-4 w-4" /> Delete</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  const searching = !!searchQuery;
  return (
    <div
      className="relative min-h-[60vh]"
      onDragEnter={(e) => { if (!canEdit || !hasFiles(e)) return; depth.current++; setDragging(true); }}
      onDragLeave={() => { if (--depth.current <= 0) { depth.current = 0; setDragging(false); } }}
      onDragOver={(e) => { if (canEdit && hasFiles(e)) e.preventDefault(); }}
      onDrop={(e) => dropFiles(e, folder.id, folder.name)}
    >
      {/* breadcrumb */}
      <nav aria-label="Folder path" className="mb-3 flex flex-wrap items-center gap-1 text-sm">
        <Link href="/storage" className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900">Storage</Link>
        {crumbs.map((c, i) => (
          <React.Fragment key={c.id}>
            <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
            {i === crumbs.length - 1 && !searching
              ? <span className="px-1.5 py-0.5 font-semibold text-slate-900">{c.name}</span>
              : <Link href={href(c.id)} className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900">{c.name}</Link>}
          </React.Fragment>
        ))}
        {searching && <><ChevronRight className="h-3.5 w-3.5 text-slate-300" /><span className="px-1.5 py-0.5 font-semibold text-slate-900">Search: “{searchQuery}”</span></>}
        {!client.is_active && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">Archived client — files are kept</span>}
      </nav>

      {/* toolbar */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <form
          className="relative w-full min-w-0 sm:w-auto sm:max-w-xs sm:flex-1"
          onSubmit={(e) => { e.preventDefault(); const q = String(new FormData(e.currentTarget).get('q') ?? '').trim(); setParam('q', q || null); }}
        >
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input name="q" defaultValue={searchQuery} key={searchQuery} placeholder={`Search ${client.name}`} className="pl-9" />
          {searching && <button type="button" onClick={() => setParam('q', null)} className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700" aria-label="Clear search"><X className="h-4 w-4" /></button>}
        </form>
        <Select value={`${sort}:${dir === -1 ? 'desc' : 'asc'}`} className="w-auto min-w-0 flex-1 sm:flex-none" aria-label="Sort"
          onChange={(e) => { const [s, d] = e.target.value.split(':'); const p = new URLSearchParams(params.toString()); p.set('sort', s); if (d === 'desc') p.set('dir', 'desc'); else p.delete('dir'); router.replace(`${pathname}?${p}`, { scroll: false }); }}>
          <option value="name:asc">Name A–Z</option>
          <option value="name:desc">Name Z–A</option>
          <option value="modified:desc">Last modified (newest)</option>
          <option value="modified:asc">Last modified (oldest)</option>
          <option value="size:desc">Size (largest)</option>
          <option value="size:asc">Size (smallest)</option>
          <option value="type:asc">File type</option>
        </Select>
        <div className="flex rounded-lg border border-slate-200 bg-white p-0.5">
          <button type="button" onClick={() => changeView('list')} className={cn('rounded-md p-1.5', view === 'list' ? 'bg-slate-100 text-slate-900' : 'text-slate-400 hover:text-slate-700')} aria-label="List view" title="List view"><List className="h-4 w-4" /></button>
          <button type="button" onClick={() => changeView('grid')} className={cn('rounded-md p-1.5', view === 'grid' ? 'bg-slate-100 text-slate-900' : 'text-slate-400 hover:text-slate-700')} aria-label="Grid view" title="Grid view"><LayoutGrid className="h-4 w-4" /></button>
        </div>
        <Button variant="ghost" size="sm" onClick={() => sync(false)} disabled={syncing} title="Pick up changes made directly in Google Drive">
          <RefreshCw className={cn('h-4 w-4', syncing && 'animate-spin')} /> <span className="hidden sm:inline">Sync</span>
        </Button>
        <div className="ml-auto flex items-center gap-2">
          {level === 'manager' && <Button variant="outline" size="sm" onClick={() => setAccessOpen(true)}><ShieldCheck className="h-4 w-4" /> Access</Button>}
          {canEdit && !searching && (
            <>
              <Button variant="outline" size="sm" onClick={() => setNewFolder(true)}><FolderPlus className="h-4 w-4" /> New folder</Button>
              <Button size="sm" onClick={() => fileInput.current?.click()}><Upload className="h-4 w-4" /> Upload</Button>
              <input ref={fileInput} type="file" multiple hidden onChange={(e) => { add(Array.from(e.target.files ?? []), folder.id, folder.name); e.target.value = ''; }} />
            </>
          )}
        </div>
      </div>

      {!canEdit && <p className="mb-3 text-xs text-slate-500">You have view access: you can preview and download files here.</p>}

      {/* contents */}
      {items.length === 0 ? (
        <div className={cn('rounded-xl border-2 border-dashed border-slate-200 bg-white', canEdit && 'cursor-pointer hover:border-navy-300')}
          onClick={() => canEdit && !searching && fileInput.current?.click()}>
          <EmptyState
            icon={searching ? <Search className="h-5 w-5" /> : <Upload className="h-5 w-5" />}
            title={searching ? 'Nothing matches that search' : 'This folder is empty'}
            description={searching ? 'Try another name or file type.' : canEdit ? 'Drag files here, or click to upload. You can also create sub-folders.' : 'Nothing has been uploaded here yet.'}
          />
        </div>
      ) : view === 'list' ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="w-[46%] px-4 py-2.5 font-medium"><button type="button" onClick={() => setParam('sort', null)} className="inline-flex items-center gap-1 hover:text-slate-800">Name <ArrowDownAZ className="h-3.5 w-3.5" /></button></th>
                {searching && <th className="hidden px-3 py-2.5 font-medium md:table-cell">Location</th>}
                <th className="hidden px-3 py-2.5 font-medium md:table-cell">Uploaded by</th>
                <th className="hidden px-3 py-2.5 font-medium sm:table-cell">Last modified</th>
                <th className="hidden px-3 py-2.5 font-medium lg:table-cell">Type</th>
                <th className="px-3 py-2.5 text-right font-medium">Size</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((it) => {
                const kind: FileKind = it.kind === 'folder' ? 'folder' : fileKind(it.name, it.mime_type);
                return (
                  <tr key={it.id}
                    className={cn('cursor-pointer hover:bg-slate-50', dropTarget === it.id && 'bg-navy-50 ring-2 ring-navy-300 ring-inset')}
                    onClick={() => open(it)}
                    onDragOver={it.kind === 'folder' && canEdit ? (e) => { if (hasFiles(e)) { e.preventDefault(); setDropTarget(it.id); } } : undefined}
                    onDragLeave={it.kind === 'folder' ? () => setDropTarget(null) : undefined}
                    onDrop={it.kind === 'folder' && canEdit ? (e) => dropFiles(e, it.id, it.name) : undefined}>
                    <td className="max-w-0 px-4 py-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <FileIcon kind={kind} className="shrink-0" />
                        <span className="truncate font-medium text-slate-800" title={it.name}>{it.name}</span>
                      </div>
                    </td>
                    {searching && <td className="hidden max-w-[220px] truncate px-3 py-2.5 text-xs text-slate-500 md:table-cell" title={it.kind === 'file' ? it.path : ''}>{it.kind === 'file' ? it.path : ''}</td>}
                    <td className="hidden px-3 py-2.5 text-slate-600 md:table-cell">{it.kind === 'file' ? it.uploader ?? '—' : '—'}</td>
                    <td className="hidden px-3 py-2.5 whitespace-nowrap text-slate-600 sm:table-cell">{fmtDate(it.kind === 'file' ? it.modified_at : it.updated_at)}</td>
                    <td className="hidden px-3 py-2.5 text-slate-500 lg:table-cell">{KIND_LABEL[kind]}</td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap text-slate-600 tabular-nums">{it.kind === 'file' ? formatBytes(it.size_bytes) : '—'}</td>
                    <td className="px-2 py-1.5 text-right"><Menu it={it} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {items.map((it) => {
            const kind: FileKind = it.kind === 'folder' ? 'folder' : fileKind(it.name, it.mime_type);
            const thumb = it.kind === 'file' && kind === 'image' && (it.size_bytes ?? 0) < 8 * 1024 * 1024 && !/heic|tiff?|svg/i.test(it.name);
            return (
              <div key={it.id} role="button" tabIndex={0} onClick={() => open(it)} onKeyDown={(e) => { if (e.key === 'Enter') open(it); }}
                onDragOver={it.kind === 'folder' && canEdit ? (e) => { if (hasFiles(e)) { e.preventDefault(); setDropTarget(it.id); } } : undefined}
                onDragLeave={it.kind === 'folder' ? () => setDropTarget(null) : undefined}
                onDrop={it.kind === 'folder' && canEdit ? (e) => dropFiles(e, it.id, it.name) : undefined}
                className={cn('group relative cursor-pointer overflow-hidden rounded-xl border border-slate-200 bg-white transition-shadow hover:shadow-md', dropTarget === it.id && 'ring-2 ring-navy-400')}>
                {it.kind === 'folder' ? (
                  <div className="flex items-center gap-2.5 px-3 py-3.5">
                    <FileIcon kind="folder" className="h-6 w-6 shrink-0" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800" title={it.name}>{it.name}</span>
                    <Menu it={it} />
                  </div>
                ) : (
                  <>
                    <div className="flex aspect-[4/3] items-center justify-center bg-slate-50">
                      {thumb
                        ? <img src={`/api/storage/files/${it.id}`} alt="" loading="lazy" className="h-full w-full object-cover" />
                        : <FileIcon kind={kind} className="h-10 w-10" />}
                    </div>
                    <div className="flex items-center gap-1.5 border-t border-slate-100 px-2.5 py-2">
                      <FileIcon kind={kind} className="h-4 w-4 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium text-slate-800" title={it.name}>{it.name}</div>
                        <div className="truncate text-[11px] text-slate-500">{formatBytes(it.size_bytes)} · {fmtDate(it.modified_at)}</div>
                      </div>
                      <Menu it={it} />
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* drop overlay */}
      {dragging && canEdit && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-navy-400 bg-navy-50/80">
          <div className="rounded-xl bg-white px-5 py-4 text-center shadow-lg">
            <Upload className="mx-auto h-6 w-6 text-navy-700" />
            <div className="mt-1.5 text-sm font-semibold text-slate-900">Drop to upload to “{dropTarget ? items.find((i) => i.id === dropTarget)?.name : folder.name}”</div>
            <div className="text-xs text-slate-500">Files go straight to Google Drive</div>
          </div>
        </div>
      )}

      {/* ---- dialogs ---- */}
      <NameDialog open={newFolder} onOpenChange={setNewFolder} title="New folder" label="Folder name" initial="" busy={busy} confirm="Create"
        onSubmit={async (name) => { if (await act(() => call('POST', '/api/storage/folders', { parentId: folder.id, name }), `Folder “${name}” created`)) setNewFolder(false); }} />
      <NameDialog open={!!renaming} onOpenChange={(o) => !o && setRenaming(null)} title={`Rename ${renaming?.kind ?? ''}`} label="New name" initial={renaming?.name ?? ''} busy={busy} confirm="Rename"
        onSubmit={async (name) => { if (renaming && await act(() => call('PATCH', '/api/storage/items', { kind: renaming.kind, id: renaming.id, name }), 'Renamed')) setRenaming(null); }} />
      {moving && (
        <FolderPicker open onOpenChange={(o) => !o && setMoving(null)} folders={allFolders}
          title={moving.copy ? `Make a copy of “${moving.item.name}”` : `Move “${moving.item.name}”`}
          confirm={moving.copy ? 'Copy here' : 'Move here'} busy={busy}
          exclude={moving.item.kind === 'folder' ? moving.item.id : null}
          current={moving.item.kind === 'folder' ? moving.item.parent_id : moving.item.folder_id}
          onPick={async (target) => {
            const it = moving.item;
            const done = moving.copy
              ? await act(() => call('POST', '/api/storage/copy', { fileId: it.id, folderId: target }), 'Copy created')
              : await act(() => call('PATCH', '/api/storage/items', { kind: it.kind, id: it.id, parentId: target }), 'Moved');
            if (done) setMoving(null);
          }} />
      )}
      <ConfirmDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} danger loading={busy}
        title={`Delete ${deleting?.kind === 'folder' ? 'folder' : 'file'}?`} confirmLabel="Delete"
        description={deleting?.kind === 'folder'
          ? <>“{deleting.name}” and <b>everything inside it</b> will be moved to the Google Drive trash (restorable there for 30 days) and removed from the app.</>
          : <>“{deleting?.name}” will be moved to the Google Drive trash (restorable there for 30 days) and removed from the app.</>}
        onConfirm={async () => { if (deleting && await act(() => call('DELETE', '/api/storage/items', { kind: deleting.kind, id: deleting.id }), 'Deleted')) setDeleting(null); }} />
      {preview && <PreviewDialog file={preview} onClose={() => setPreview(null)} onDownload={() => download(preview)} />}
      {level === 'manager' && <AccessDialog open={accessOpen} onOpenChange={setAccessOpen} clientId={client.id} clientName={client.name} access={access} people={people} />}
    </div>
  );
}

function NameDialog({ open, onOpenChange, title, label, initial, confirm, busy, onSubmit }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; label: string; initial: string; confirm: string; busy: boolean; onSubmit: (name: string) => void;
}) {
  const [v, setV] = React.useState(initial);
  React.useEffect(() => { if (open) setV(initial); }, [open, initial]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} size="sm">
        <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) onSubmit(v.trim()); }}>
          <DialogBody>
            <label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor="storage-name">{label}</label>
            <Input id="storage-name" autoFocus value={v} onChange={(e) => setV(e.target.value)} maxLength={200}
              onFocus={(e) => { const dot = e.target.value.lastIndexOf('.'); e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length); }} />
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={busy} disabled={!v.trim()}>{confirm}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Folder tree of this client, to choose where to move / copy something. */
function FolderPicker({ open, onOpenChange, folders, title, confirm, busy, exclude, current, onPick }: {
  open: boolean; onOpenChange: (o: boolean) => void; folders: SFolder[]; title: string; confirm: string; busy: boolean;
  exclude: string | null; current: string | null; onPick: (id: string) => void;
}) {
  const [sel, setSel] = React.useState<string | null>(null);
  const kids = React.useMemo(() => {
    const m = new Map<string | null, SFolder[]>();
    for (const f of folders) m.set(f.parent_id, [...(m.get(f.parent_id) ?? []), f]);
    for (const v of m.values()) v.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return m;
  }, [folders]);
  const root = folders.find((f) => f.is_root);
  const Node = ({ f, depth }: { f: SFolder; depth: number }) => {
    if (f.id === exclude) return null;
    return (
      <>
        <button type="button" onClick={() => setSel(f.id)} disabled={f.id === current}
          className={cn('flex w-full items-center gap-2 rounded-md py-1.5 pr-2 text-left text-sm', sel === f.id ? 'bg-navy-50 font-medium text-navy-900' : 'hover:bg-slate-50', f.id === current && 'cursor-default opacity-50')}
          style={{ paddingLeft: 8 + depth * 18 }}>
          <FileIcon kind="folder" className="h-4 w-4 shrink-0" />
          <span className="truncate">{f.name}</span>
          {f.id === current && <span className="ml-auto text-[11px] text-slate-400">current</span>}
        </button>
        {(kids.get(f.id) ?? []).map((c) => <Node key={c.id} f={c} depth={depth + 1} />)}
      </>
    );
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} description="Choose a folder" size="md">
        <DialogBody className="max-h-[55vh]">{root ? <Node f={root} depth={0} /> : null}</DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!sel} loading={busy} onClick={() => sel && onPick(sel)}>{confirm}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PreviewDialog({ file, onClose, onDownload }: { file: SFile; onClose: () => void; onDownload: () => void }) {
  const kind = fileKind(file.name, file.mime_type);
  const src = `/api/storage/files/${file.id}`;
  const [loaded, setLoaded] = React.useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={file.name} description={`${KIND_LABEL[kind]} · ${formatBytes(file.size_bytes)} · ${file.uploader ? `uploaded by ${file.uploader} · ` : ''}${fmtDateTime(file.modified_at)}`} size="xl">
        <DialogBody className="flex min-h-[40vh] items-center justify-center bg-slate-950/[0.03] p-3">
          {kind === 'image' ? (
            <>
              {!loaded && <Loader2 className="h-6 w-6 animate-spin text-slate-400" />}
              <img src={src} alt={file.name} onLoad={() => setLoaded(true)} className={cn('max-h-[70vh] max-w-full rounded object-contain', !loaded && 'hidden')} />
            </>
          ) : kind === 'video' ? (
            <video src={src} controls autoPlay playsInline className="max-h-[70vh] max-w-full rounded bg-black" />
          ) : kind === 'audio' ? (
            <audio src={src} controls autoPlay className="w-full max-w-lg" />
          ) : kind === 'pdf' || kind === 'text' ? (
            <iframe src={src} title={file.name} className="h-[70vh] w-full rounded border-0 bg-white" />
          ) : (
            <EmptyState icon={<FileIcon kind={kind} className="h-6 w-6" />} title="No preview for this type of file" description="Download it to open it on your device." />
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <Button onClick={onDownload}><Download className="h-4 w-4" /> Download</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
