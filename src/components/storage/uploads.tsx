'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { CheckCircle2, ChevronDown, ChevronUp, Loader2, RotateCw, X, XCircle } from 'lucide-react';
import { cn, formatBytes } from '@/lib/utils';
import { FileIcon, fileKind } from './file-icon';

/**
 * Background upload queue for Storage. Files go from the browser straight to Google Drive in
 * 8 MB chunks over a resumable session, so big videos survive a dropped connection: a failed
 * upload resumes from the last chunk Google confirmed. Uploads keep running while you browse Storage.
 */

type Status = 'queued' | 'uploading' | 'finishing' | 'done' | 'error' | 'cancelled';
export interface UploadItem {
  id: string; file: File; folderId: string; folderName: string;
  status: Status; sent: number; error?: string; savedAs?: string; renamed?: boolean;
  session?: string; xhr?: XMLHttpRequest | null;
}

const CHUNK = 8 * 1024 * 1024; // multiple of 256 KB, as Drive requires
const PARALLEL = 3;

interface Ctx { add: (files: File[], folderId: string, folderName: string) => void }
const UploadCtx = React.createContext<Ctx | null>(null);
export function useUploads() {
  const c = React.useContext(UploadCtx);
  if (!c) throw new Error('useUploads must be inside UploadProvider');
  return c;
}

class UploadError extends Error { constructor(msg: string, public retry: 'resume' | 'restart' | 'no' = 'resume') { super(msg); } }

function put(url: string, body: Blob | null, headers: Record<string, string>, onProgress: (n: number) => void, setXhr: (x: XMLHttpRequest | null) => void) {
  return new Promise<XMLHttpRequest>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    setXhr(xhr);
    xhr.open('PUT', url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded); };
    xhr.onload = () => { setXhr(null); resolve(xhr); };
    xhr.onerror = () => { setXhr(null); reject(new UploadError('Connection lost')); };
    xhr.onabort = () => { setXhr(null); reject(new UploadError('Cancelled', 'no')); };
    xhr.send(body);
  });
}

/** How much Google has already stored for this session (to resume after a failure). */
async function confirmedBytes(url: string, size: number, setXhr: (x: XMLHttpRequest | null) => void): Promise<{ done: { id: string } } | { offset: number }> {
  const x = await put(url, null, { 'Content-Range': `bytes */${size}` }, () => {}, setXhr);
  if (x.status === 200 || x.status === 201) return { done: JSON.parse(x.responseText) as { id: string } };
  if (x.status === 308) { const r = x.getResponseHeader('Range'); return { offset: r ? Number(r.split('-')[1]) + 1 : 0 }; }
  if (x.status === 404 || x.status === 410) throw new UploadError('Upload link expired', 'restart');
  throw new UploadError(`Google Drive answered ${x.status}`);
}

export function UploadProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [items, setItems] = React.useState<UploadItem[]>([]);
  const [open, setOpen] = React.useState(true);
  const ref = React.useRef<UploadItem[]>([]);
  ref.current = items;
  const patch = React.useCallback((id: string, p: Partial<UploadItem>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x))), []);
  const running = React.useRef(new Set<string>());

  const run = React.useCallback(async (item: UploadItem) => {
    running.current.add(item.id);
    const setXhr = (xhr: XMLHttpRequest | null) => { const it = ref.current.find((x) => x.id === item.id); if (it) it.xhr = xhr; };
    let session = item.session;
    try {
      patch(item.id, { status: 'uploading', error: undefined });
      const f = item.file;
      if (!session) {
        const r = await fetch('/api/storage/upload', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ folderId: item.folderId, name: f.name, type: f.type, size: f.size }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new UploadError(j.error || 'Could not start the upload', r.status >= 500 || r.status === 429 ? 'resume' : 'no');
        session = j.data.uploadUrl as string;
        patch(item.id, { session, savedAs: j.data.name !== f.name ? j.data.name : undefined, renamed: !!j.data.renamed });
      }
      let offset = 0;
      let done: { id: string } | null = null;
      if (item.sent > 0) {
        const c = await confirmedBytes(session, f.size, setXhr);
        if ('done' in c) done = c.done; else offset = c.offset;
      }
      let failures = 0;
      while (!done && offset < f.size) {
        if (ref.current.find((x) => x.id === item.id)?.status === 'cancelled') throw new UploadError('Cancelled', 'no');
        const end = Math.min(offset + CHUNK, f.size);
        try {
          const x = await put(session, f.slice(offset, end), { 'Content-Range': `bytes ${offset}-${end - 1}/${f.size}` }, (n) => patch(item.id, { sent: offset + n }), setXhr);
          if (x.status === 200 || x.status === 201) { done = JSON.parse(x.responseText); break; }
          if (x.status === 308) {
            const r = x.getResponseHeader('Range');
            offset = r ? Number(r.split('-')[1]) + 1 : end;
            failures = 0;
            patch(item.id, { sent: offset });
            continue;
          }
          if (x.status === 404 || x.status === 410) throw new UploadError('Upload link expired', 'restart');
          if (x.status === 403) throw new UploadError('Google Drive is full or refused the file.', 'no');
          throw new UploadError(`Google Drive answered ${x.status}`);
        } catch (e) {
          if (!(e instanceof UploadError) || e.retry !== 'resume' || ++failures > 5) throw e;
          await new Promise((r) => setTimeout(r, Math.min(15000, 1000 * 2 ** failures)));
          const c = await confirmedBytes(session, f.size, setXhr);
          if ('done' in c) done = c.done; else offset = c.offset;
        }
      }
      if (!done) throw new UploadError('Upload did not finish');
      patch(item.id, { status: 'finishing', sent: f.size });
      const r = await fetch('/api/storage/upload/complete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId: item.folderId, driveFileId: done.id }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new UploadError(j.error || 'Could not save the upload', 'resume');
      patch(item.id, { status: 'done', savedAs: j.data?.name && j.data.name !== f.name ? j.data.name : undefined });
      router.refresh();
    } catch (e) {
      const err = e as UploadError;
      if (err.retry === 'restart') patch(item.id, { session: undefined, sent: 0 });
      const cancelled = ref.current.find((x) => x.id === item.id)?.status === 'cancelled' || err.message === 'Cancelled';
      patch(item.id, { status: cancelled ? 'cancelled' : 'error', error: cancelled ? undefined : err.message || 'Upload failed' });
      if (!cancelled) toast.error(`${item.file.name}: ${err.message || 'upload failed'}`);
    } finally {
      running.current.delete(item.id);
    }
  }, [patch, router]);

  // simple scheduler: up to PARALLEL uploads at once
  React.useEffect(() => {
    const active = items.filter((x) => x.status === 'uploading' || x.status === 'finishing').length;
    const next = items.filter((x) => x.status === 'queued' && !running.current.has(x.id)).slice(0, Math.max(0, PARALLEL - active));
    next.forEach((x) => { void run(x); });
  }, [items, run]);

  // warn before closing the tab mid-upload
  React.useEffect(() => {
    const busy = items.some((x) => x.status === 'queued' || x.status === 'uploading' || x.status === 'finishing');
    if (!busy) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [items]);

  const add = React.useCallback((files: File[], folderId: string, folderName: string) => {
    if (!files.length) return;
    setOpen(true);
    setItems((xs) => [...xs, ...files.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, folderId, folderName, status: 'queued' as Status, sent: 0,
    }))]);
  }, []);

  const retry = (id: string) => patch(id, { status: 'queued', error: undefined });
  const cancel = (id: string) => { const it = ref.current.find((x) => x.id === id); patch(id, { status: 'cancelled' }); it?.xhr?.abort(); };
  const clearDone = () => setItems((xs) => xs.filter((x) => x.status !== 'done' && x.status !== 'cancelled'));

  const busy = items.filter((x) => ['queued', 'uploading', 'finishing'].includes(x.status)).length;
  const failed = items.filter((x) => x.status === 'error').length;

  return (
    <UploadCtx.Provider value={{ add }}>
      {children}
      {items.length > 0 && (
        <div className="fixed right-3 bottom-3 z-40 w-[min(380px,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center gap-2 bg-navy-900 px-3 py-2 text-sm text-white">
            <span className="flex-1 font-medium">
              {busy ? `Uploading ${busy} file${busy === 1 ? '' : 's'}…` : failed ? `${failed} upload${failed === 1 ? '' : 's'} failed` : 'Uploads complete'}
            </span>
            <button type="button" onClick={() => setOpen((o) => !o)} className="rounded p-1 hover:bg-white/10" aria-label={open ? 'Collapse' : 'Expand'}>
              {open ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
            </button>
            {!busy && <button type="button" onClick={clearDone} className="rounded p-1 hover:bg-white/10" aria-label="Close"><X className="h-4 w-4" /></button>}
          </div>
          {open && (
            <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
              {items.map((x) => {
                const pct = x.file.size ? Math.round((x.sent / x.file.size) * 100) : 100;
                return (
                  <li key={x.id} className="flex items-center gap-2.5 px-3 py-2">
                    <FileIcon kind={fileKind(x.file.name, x.file.type)} className="h-4 w-4 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-slate-800" title={x.file.name}>{x.savedAs ?? x.file.name}</div>
                      <div className="truncate text-[11px] text-slate-500">
                        {x.status === 'error' ? <span className="text-red-600">{x.error}</span>
                          : x.status === 'done' ? <>Saved in {x.folderName}{x.renamed ? ' — renamed, a file with that name was already there' : ''}</>
                          : x.status === 'cancelled' ? 'Cancelled'
                          : x.status === 'queued' ? `Waiting · ${formatBytes(x.file.size)}`
                          : x.status === 'finishing' ? 'Saving…'
                          : `${pct}% · ${formatBytes(x.sent)} of ${formatBytes(x.file.size)}`}
                      </div>
                      {(x.status === 'uploading' || x.status === 'finishing') && (
                        <div className="mt-1 h-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-navy-600 transition-all" style={{ width: `${pct}%` }} /></div>
                      )}
                    </div>
                    {x.status === 'done' ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      : x.status === 'error' ? (
                        <>
                          <button type="button" onClick={() => retry(x.id)} className={cn('rounded p-1 text-navy-700 hover:bg-navy-50')} title="Retry" aria-label="Retry"><RotateCw className="h-4 w-4" /></button>
                          <XCircle className="h-4 w-4 shrink-0 text-red-500" />
                        </>
                      )
                      : x.status === 'cancelled' ? null
                      : (
                        <>
                          {x.status !== 'queued' && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-400" />}
                          <button type="button" onClick={() => cancel(x.id)} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Cancel" aria-label="Cancel"><X className="h-4 w-4" /></button>
                        </>
                      )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </UploadCtx.Provider>
  );
}
