import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Lock } from 'lucide-react';
import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { Card, EmptyState } from '@/components/ui/primitives';
import { FileManager, type SFile, type SFolder } from '@/components/storage/file-manager';

export const metadata = { title: 'Storage' };

type FileRow = { id: string; folder_id: string; name: string; mime_type: string | null; size_bytes: number | null; modified_at: string; created_at: string; uploader: { full_name: string } | null };

/** One client's storage: /storage/<client>?f=<folder>&q=<search> */
export default async function ClientStoragePage({ params, searchParams }: {
  params: Promise<{ clientId: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireSession();
  const { clientId } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(clientId)) notFound();
  const supabase = await createClient();

  const [{ data: level }, { data: client }] = await Promise.all([
    supabase.rpc('storage_level', { p_client: clientId }),
    supabase.from('clients').select('id, name, is_active').eq('id', clientId).maybeSingle(),
  ]);
  if (!client) notFound();
  if (!level) {
    return (
      <Card className="mx-auto mt-10 max-w-lg">
        <EmptyState icon={<Lock className="h-5 w-5" />} title={`You don’t have access to ${client.name}’s storage`}
          description="Ask an admin to give you Viewer or Editor access." action={<Link href="/storage" className="text-sm font-medium text-navy-700 underline">Back to Storage</Link>} />
      </Card>
    );
  }

  const { data: folderRows } = await supabase.from('storage_folders')
    .select('id, parent_id, name, updated_at, is_root, synced_at, drive_id').eq('client_id', clientId).not('drive_id', 'is', null);
  const allFolders = (folderRows ?? []) as (SFolder & { synced_at: string | null })[];
  const root = allFolders.find((f) => f.is_root);
  if (!root) {
    return (
      <Card className="mx-auto mt-10 max-w-lg">
        <EmptyState icon={<Lock className="h-5 w-5" />} title="This client’s folder is still being set up"
          description="Open Storage again in a moment. If this keeps happening, check that Google Drive is connected in Settings → Integrations."
          action={<Link href="/storage" className="text-sm font-medium text-navy-700 underline">Back to Storage</Link>} />
      </Card>
    );
  }
  const byId = new Map(allFolders.map((f) => [f.id, f]));
  const current = sp.f ? byId.get(sp.f) : root;
  if (!current) redirect(`/storage/${clientId}`);

  const crumbs: { id: string; name: string }[] = [];
  for (let f: SFolder | undefined = current, i = 0; f && i < 64; f = f.parent_id ? byId.get(f.parent_id) : undefined, i++) crumbs.unshift({ id: f.id, name: f.is_root ? client.name : f.name });
  const pathOf = (folderId: string) => {
    const parts: string[] = [];
    for (let f = byId.get(folderId), i = 0; f && i < 64; f = f.parent_id ? byId.get(f.parent_id) : undefined, i++) parts.unshift(f.is_root ? client.name : f.name);
    return parts.join(' / ');
  };

  const q = (sp.q ?? '').trim().slice(0, 100);
  const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  let filesQ = supabase.from('storage_files')
    .select('id, folder_id, name, mime_type, size_bytes, modified_at, created_at, uploader:profiles!storage_files_uploaded_by_fkey(full_name)')
    .eq('client_id', clientId).limit(2000);
  filesQ = q ? filesQ.ilike('name', like) : filesQ.eq('folder_id', current.id);

  const isManager = level === 'manager';
  const [{ data: fileRows }, accessRes, peopleRes] = await Promise.all([
    filesQ,
    isManager ? supabase.from('storage_access').select('profile_id, level').eq('client_id', clientId) : Promise.resolve({ data: [] }),
    isManager ? supabase.from('profiles').select('id, full_name, avatar_url, job_title').eq('is_active', true).order('full_name') : Promise.resolve({ data: [] }),
  ]);

  const files: SFile[] = ((fileRows ?? []) as unknown as FileRow[]).map((f) => ({
    id: f.id, folder_id: f.folder_id, name: f.name, mime_type: f.mime_type, size_bytes: f.size_bytes,
    modified_at: f.modified_at, created_at: f.created_at, uploader: f.uploader?.full_name ?? null,
    path: q ? pathOf(f.folder_id) : undefined,
  }));
  const subfolders = q
    ? allFolders.filter((f) => !f.is_root && f.name.toLowerCase().includes(q.toLowerCase()))
    : allFolders.filter((f) => f.parent_id === current.id);

  return (
    <FileManager
      client={client}
      level={level as 'viewer' | 'editor' | 'manager'}
      folder={{ id: current.id, name: current.is_root ? client.name : current.name, is_root: current.is_root }}
      crumbs={crumbs}
      allFolders={allFolders.map((f) => (f.is_root ? { ...f, name: client.name } : f))}
      subfolders={subfolders}
      files={files}
      searchQuery={q}
      syncedAt={current.synced_at}
      access={(accessRes.data ?? []) as { profile_id: string; level: 'viewer' | 'editor' }[]}
      people={(peopleRes.data ?? []) as { id: string; full_name: string; avatar_url: string | null; job_title: string | null }[]}
    />
  );
}
