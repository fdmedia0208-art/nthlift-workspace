import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  DRIVE_FOLDER_MIME, DriveError, DriveNotConnected, cleanDriveName, driveCopy, driveCreateFolder, driveGet, driveList,
  driveMove, driveRename, driveStartUpload, driveTrash, storageRootFolder, type DriveItem,
} from '@/lib/google-drive';

/**
 * Storage module: a Google Drive folder per client (NthLift Storage / <Client> / …).
 * Drive holds the files; storage_folders / storage_files hold metadata + Drive ids.
 * Every function here checks the caller's access first and writes with the service role.
 */

export type StorageLevel = 'viewer' | 'editor' | 'manager';
export const DEFAULT_SUBFOLDERS = ['Videos', 'Images', 'Documents', 'Projects'];
export const MAX_UPLOAD_BYTES = 10 * 1024 ** 3; // 10 GB per file
const BLOCKED_EXT = /\.(exe|msi|bat|cmd|com|scr|pif|cpl|ps1|vbs|vbe|jse?|wsf|wsh|hta|jar|dll|sys|lnk|reg)$/i;

/** A message that is safe and useful to show to people (never a raw backend error). */
export class StorageError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function friendlyStorageError(e: unknown): { message: string; status: number } {
  if (e instanceof StorageError) return { message: e.message, status: e.status };
  if (e instanceof DriveNotConnected) return { message: 'Google Drive is not connected. An admin can connect it in Settings → Integrations.', status: 409 };
  if (e instanceof DriveError) {
    const status = { auth: 409, quota: 507, not_found: 404, forbidden: 403, rate: 429, unavailable: 503, other: 502 }[e.kind];
    return { message: e.message, status };
  }
  const msg = (e as { message?: string })?.message ?? '';
  if (/duplicate key|23505|unique/i.test(msg)) return { message: 'Something with that name is already in this folder. Pick a different name.', status: 409 };
  if (/moved into itself/i.test(msg)) return { message: 'A folder can’t be moved into itself or one of its own sub-folders.', status: 400 };
  if (/fetch failed|network|ECONN|ETIMEDOUT/i.test(msg)) return { message: 'Could not reach Google Drive. Check the connection and try again.', status: 503 };
  console.error('Storage error', e);
  return { message: 'Something went wrong with Storage. Please try again.', status: 500 };
}

function admin() {
  const a = createAdminClient();
  if (!a) throw new StorageError('Storage is not set up on the server yet (missing service key).', 500);
  return a;
}

type FolderRow = { id: string; client_id: string; parent_id: string | null; name: string; drive_id: string | null; drive_name: string | null; is_root: boolean; created_at: string };
type FileRow = { id: string; client_id: string; folder_id: string; drive_id: string; name: string; mime_type: string | null; size_bytes: number | null };

/* ------------------------------------------------------------------ access */
export async function levelFor(clientId: string, userId: string): Promise<StorageLevel | null> {
  const { data, error } = await admin().rpc('storage_level', { p_client: clientId, p_user: userId });
  if (error) throw error;
  return (data as StorageLevel | null) ?? null;
}

const RANK: Record<StorageLevel, number> = { viewer: 1, editor: 2, manager: 3 };
async function requireLevel(clientId: string, userId: string, need: StorageLevel) {
  const lv = await levelFor(clientId, userId);
  if (!lv) throw new StorageError('You don’t have access to this client’s storage.', 403);
  if (RANK[lv] < RANK[need]) throw new StorageError(need === 'manager' ? 'Only storage admins can do this.' : 'You can view this client’s files but not change them. Ask an admin for Editor access.', 403);
  return lv;
}

async function getFolder(id: string) {
  const { data } = await admin().from('storage_folders').select('*').eq('id', id).maybeSingle();
  if (!data) throw new StorageError('That folder no longer exists. Refresh the page.', 404);
  return data as FolderRow;
}
async function getFile(id: string) {
  const { data } = await admin().from('storage_files').select('*').eq('id', id).maybeSingle();
  if (!data) throw new StorageError('That file no longer exists. Refresh the page.', 404);
  return data as FileRow;
}
function driveIdOf(f: FolderRow) {
  if (!f.drive_id) throw new StorageError('This folder is still being created in Google Drive. Try again in a moment.', 409);
  return f.drive_id;
}

async function log(clientId: string | null, actorId: string | null, action: string, kind: 'file' | 'folder' | 'client' | 'access', name: string | null, detail: Record<string, unknown> = {}) {
  await admin().from('storage_activity').insert({ client_id: clientId, actor_id: actorId, action, item_kind: kind, item_name: name, detail });
}

/* ------------------------------------------------------------------ folders (claim → Drive → confirm) */
/**
 * Creates a folder exactly once, even if two requests race: the DB row (unique name per parent,
 * one root per client) is claimed first, then the Drive folder is made, then its id is saved.
 */
async function createFolderRow(opts: { clientId: string; parent: FolderRow | null; name: string; userId: string | null; isRoot?: boolean; driveParent: string }) {
  const a = admin();
  const name = cleanDriveName(opts.name).slice(0, 200);
  const { data: claim, error } = await a.from('storage_folders').insert({
    client_id: opts.clientId, parent_id: opts.parent?.id ?? null, name, is_root: !!opts.isRoot, created_by: opts.userId,
  }).select('*').single();
  if (error) throw error;
  try {
    const d = await driveCreateFolder(name, opts.driveParent, { nthliftStorageClient: opts.clientId, nthliftStorageFolder: claim.id });
    const { data } = await a.from('storage_folders').update({ drive_id: d.id, drive_name: d.name, synced_at: new Date().toISOString() }).eq('id', claim.id).select('*').single();
    return data as FolderRow;
  } catch (e) {
    await a.from('storage_folders').delete().eq('id', claim.id);
    throw e;
  }
}

/**
 * Makes sure every client has its root folder (with Videos / Images / Documents / Projects),
 * that root folders carry the client's current name in Drive, and clears stuck half-created rows.
 * Cheap when nothing is missing. Safe to run concurrently.
 */
export async function ensureClientRoots() {
  const a = admin();
  const stale = new Date(Date.now() - 10 * 60_000).toISOString();
  await a.from('storage_folders').delete().is('drive_id', null).lt('created_at', stale);

  const [{ data: clients }, { data: roots }] = await Promise.all([
    a.from('clients').select('id, name'),
    a.from('storage_folders').select('*').eq('is_root', true),
  ]);
  const byClient = new Map((roots ?? []).map((r: FolderRow) => [r.client_id, r]));
  const missing = (clients ?? []).filter((c: { id: string }) => !byClient.has(c.id));
  const renamed = (roots ?? []).filter((r: FolderRow) => r.drive_id && r.drive_name !== r.name);
  if (!missing.length && !renamed.length) return { created: 0, renamed: 0 };

  const storageRoot = await storageRootFolder();
  let created = 0;
  for (const c of missing as { id: string; name: string }[]) {
    let root: FolderRow;
    try {
      root = await createFolderRow({ clientId: c.id, parent: null, name: c.name, userId: null, isRoot: true, driveParent: storageRoot });
    } catch (e) {
      if (/duplicate key|23505/.test((e as Error).message ?? '')) continue; // another request is creating it
      throw e;
    }
    created++;
    for (const sub of DEFAULT_SUBFOLDERS) {
      await createFolderRow({ clientId: c.id, parent: root, name: sub, userId: null, driveParent: root.drive_id! }).catch(() => {});
    }
    await log(c.id, null, 'client_folder_created', 'client', c.name);
  }
  for (const r of renamed as FolderRow[]) {
    try {
      const d = await driveRename(r.drive_id!, r.name);
      await a.from('storage_folders').update({ drive_name: d.name }).eq('id', r.id);
    } catch (e) { if (!(e instanceof DriveError && e.kind === 'not_found')) throw e; }
  }
  return { created, renamed: renamed.length };
}

export async function createFolder(userId: string, parentId: string, name: string) {
  const parent = await getFolder(parentId);
  await requireLevel(parent.client_id, userId, 'editor');
  const clean = cleanDriveName(name ?? '').slice(0, 200);
  if (!clean || clean === 'Untitled' && !name?.trim()) throw new StorageError('Give the folder a name.');
  const f = await createFolderRow({ clientId: parent.client_id, parent, name: clean, userId, driveParent: driveIdOf(parent) });
  await log(parent.client_id, userId, 'folder_created', 'folder', f.name);
  return f;
}

/* ------------------------------------------------------------------ rename / move / copy / delete */
export async function renameItem(userId: string, kind: 'file' | 'folder', id: string, name: string) {
  const clean = cleanDriveName(name ?? '').slice(0, kind === 'file' ? 255 : 200);
  if (!name?.trim()) throw new StorageError('The name can’t be empty.');
  if (kind === 'folder') {
    const f = await getFolder(id);
    if (f.is_root) throw new StorageError('A client’s main folder takes the client’s name. Rename the client in Clients instead.');
    await requireLevel(f.client_id, userId, 'editor');
    const { error } = await admin().from('storage_folders').update({ name: clean }).eq('id', id);
    if (error) throw error; // e.g. a folder with that name already exists here
    let d;
    try { d = await driveRename(driveIdOf(f), clean); }
    catch (e) { await admin().from('storage_folders').update({ name: f.name }).eq('id', id); throw e; }
    await admin().from('storage_folders').update({ drive_name: d.name }).eq('id', id);
    await log(f.client_id, userId, 'renamed', 'folder', clean, { from: f.name });
    return;
  }
  const f = await getFile(id);
  await requireLevel(f.client_id, userId, 'editor');
  const d = await driveRename(f.drive_id, clean);
  await admin().from('storage_files').update({ name: d.name, modified_at: d.modifiedTime ?? new Date().toISOString() }).eq('id', id);
  await log(f.client_id, userId, 'renamed', 'file', d.name, { from: f.name });
}

export async function moveItem(userId: string, kind: 'file' | 'folder', id: string, targetFolderId: string) {
  const target = await getFolder(targetFolderId);
  if (kind === 'folder') {
    const f = await getFolder(id);
    if (f.is_root) throw new StorageError('A client’s main folder can’t be moved.');
    if (f.client_id !== target.client_id) throw new StorageError('Folders can only be moved within the same client.');
    await requireLevel(f.client_id, userId, 'editor');
    if (f.parent_id === target.id) return;
    const { error } = await admin().rpc('storage_move_folder', { p_folder: id, p_parent: target.id });
    if (error) throw error;
    const parent = f.parent_id ? await getFolder(f.parent_id) : null;
    try { await driveMove(driveIdOf(f), driveIdOf(target), parent?.drive_id); }
    catch (e) { if (f.parent_id) await admin().rpc('storage_move_folder', { p_folder: id, p_parent: f.parent_id }); throw e; }
    await log(f.client_id, userId, 'moved', 'folder', f.name, { to: target.name });
    return;
  }
  const f = await getFile(id);
  if (f.client_id !== target.client_id) throw new StorageError('Files can only be moved within the same client. Use Copy to send a copy to another client.');
  await requireLevel(f.client_id, userId, 'editor');
  if (f.folder_id === target.id) return;
  const from = await getFolder(f.folder_id);
  await driveMove(f.drive_id, driveIdOf(target), from.drive_id);
  await admin().from('storage_files').update({ folder_id: target.id }).eq('id', id);
  await log(f.client_id, userId, 'moved', 'file', f.name, { to: target.name });
}

/** "report.pdf" → "report (2).pdf" until the name is free in that folder. */
async function freeFileName(folderId: string, name: string) {
  const { data } = await admin().from('storage_files').select('name').eq('folder_id', folderId);
  const taken = new Set((data ?? []).map((r: { name: string }) => r.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; i < 1000; i++) {
    const n = `${base} (${i})${ext}`;
    if (!taken.has(n.toLowerCase())) return n;
  }
  return `${base} (${Date.now()})${ext}`;
}

export async function copyFile(userId: string, fileId: string, targetFolderId: string) {
  const f = await getFile(fileId);
  const target = await getFolder(targetFolderId);
  await requireLevel(f.client_id, userId, 'viewer');
  await requireLevel(target.client_id, userId, 'editor');
  const name = await freeFileName(target.id, f.name);
  const d = await driveCopy(f.drive_id, name, driveIdOf(target), { nthliftStorageClient: target.client_id, nthliftStorageFolder: target.id });
  const { data, error } = await admin().from('storage_files').insert({
    client_id: target.client_id, folder_id: target.id, drive_id: d.id, name: d.name, mime_type: d.mimeType,
    size_bytes: d.size ? Number(d.size) : f.size_bytes, md5: d.md5Checksum ?? null, uploaded_by: userId,
    modified_at: new Date().toISOString(), synced_at: new Date().toISOString(),
  }).select('id').single();
  if (error) throw error;
  await log(target.client_id, userId, 'copied', 'file', d.name, { from_file: f.name });
  return data.id as string;
}

/** Deletes = moves to the Google Drive trash (restorable there for 30 days) and removes it from the app. */
export async function deleteItem(userId: string, kind: 'file' | 'folder', id: string) {
  if (kind === 'folder') {
    const f = await getFolder(id);
    if (f.is_root) throw new StorageError('A client’s main folder can’t be deleted.');
    await requireLevel(f.client_id, userId, 'editor');
    if (f.drive_id) await driveTrash(f.drive_id);
    await admin().from('storage_folders').delete().eq('id', id);
    await log(f.client_id, userId, 'deleted', 'folder', f.name);
    return;
  }
  const f = await getFile(id);
  await requireLevel(f.client_id, userId, 'editor');
  await driveTrash(f.drive_id);
  await admin().from('storage_files').delete().eq('id', id);
  await log(f.client_id, userId, 'deleted', 'file', f.name);
}

/* ------------------------------------------------------------------ uploads */
export async function startUpload(userId: string, folderId: string, file: { name: string; type: string; size: number }, origin: string) {
  const folder = await getFolder(folderId);
  await requireLevel(folder.client_id, userId, 'editor');
  if (!(file.size > 0)) throw new StorageError('This file is empty.');
  if (file.size > MAX_UPLOAD_BYTES) throw new StorageError(`This file is too large. The limit is ${MAX_UPLOAD_BYTES / 1024 ** 3} GB per file.`, 413);
  const clean = cleanDriveName(file.name).slice(0, 255);
  if (BLOCKED_EXT.test(clean)) throw new StorageError('Program and script files (.exe, .bat, .js …) can’t be uploaded to Storage.', 415);
  const name = await freeFileName(folder.id, clean);
  const uploadUrl = await driveStartUpload({
    parentDriveId: driveIdOf(folder), name, mimeType: file.type || 'application/octet-stream', size: file.size, origin,
    appProperties: { nthliftStorageClient: folder.client_id, nthliftStorageFolder: folder.id, nthliftUploader: userId },
  });
  return { uploadUrl, name, renamed: name !== clean };
}

/** Called after the browser finished sending bytes to Drive: verifies the file and records it (idempotent). */
export async function completeUpload(userId: string, folderId: string, driveFileId: string) {
  const folder = await getFolder(folderId);
  await requireLevel(folder.client_id, userId, 'editor');
  const d = await driveGet(driveFileId);
  if (!d || d.trashed) throw new StorageError('Google Drive didn’t keep this upload. Please retry it.', 404);
  if (d.appProperties?.nthliftStorageFolder !== folder.id || !d.parents?.includes(folder.drive_id ?? '')) {
    throw new StorageError('This upload doesn’t belong to this folder.', 403);
  }
  const { data, error } = await admin().from('storage_files').upsert({
    client_id: folder.client_id, folder_id: folder.id, drive_id: d.id, name: d.name, mime_type: d.mimeType,
    size_bytes: d.size ? Number(d.size) : null, md5: d.md5Checksum ?? null, uploaded_by: userId,
    created_at: d.createdTime ?? new Date().toISOString(), modified_at: d.modifiedTime ?? new Date().toISOString(),
    synced_at: new Date().toISOString(),
  }, { onConflict: 'drive_id', ignoreDuplicates: false }).select('id, name').single();
  if (error) throw error;
  await log(folder.client_id, userId, 'uploaded', 'file', d.name, { size: d.size ? Number(d.size) : null });
  return data as { id: string; name: string };
}

/** For streaming a file to someone who may view it. */
export async function fileForViewer(userId: string, fileId: string) {
  const f = await getFile(fileId);
  await requireLevel(f.client_id, userId, 'viewer');
  return f;
}

/* ------------------------------------------------------------------ sync with Google Drive */
/**
 * Brings one folder up to date with Drive: picks up renames, moves and deletions done directly in
 * Google Drive (for items the app created), without ever creating duplicates (Drive ids are unique).
 */
export async function syncFolder(userId: string | null, folderId: string) {
  const a = admin();
  const folder = await getFolder(folderId);
  if (userId) await requireLevel(folder.client_id, userId, 'viewer');
  if (!folder.drive_id) return { changed: 0 };
  const children = await (async () => {
    try { return await driveList(folder.drive_id!); }
    catch (e) {
      if (e instanceof DriveError && e.kind === 'not_found') throw new StorageError('This folder was deleted or moved in Google Drive. Refresh to see the latest structure.', 404);
      throw e;
    }
  })();
  const now = new Date().toISOString();
  let changed = 0;

  const [{ data: dbFolders }, { data: dbFiles }] = await Promise.all([
    a.from('storage_folders').select('*').eq('parent_id', folder.id),
    a.from('storage_files').select('*').eq('folder_id', folder.id),
  ]);
  const seen = new Set<string>();
  const driveFolders = children.filter((c) => c.mimeType === DRIVE_FOLDER_MIME);
  const driveFiles = children.filter((c) => c.mimeType !== DRIVE_FOLDER_MIME);

  // folders that are (now) inside this folder in Drive
  if (driveFolders.length) {
    const { data: known } = await a.from('storage_folders').select('*').in('drive_id', driveFolders.map((d) => d.id));
    const byDrive = new Map((known ?? []).map((k: FolderRow) => [k.drive_id, k]));
    for (const d of driveFolders) {
      seen.add(d.id);
      const k = byDrive.get(d.id);
      if (k) {
        if (k.is_root) continue;
        if (k.parent_id !== folder.id) {
          const { error } = await a.rpc('storage_move_folder', { p_folder: k.id, p_parent: folder.id });
          if (!error) changed++;
        }
        if (k.name !== d.name) { await a.from('storage_folders').update({ name: d.name, drive_name: d.name }).eq('id', k.id).then(() => {}, () => {}); changed++; }
      } else {
        const { error } = await a.from('storage_folders').insert({
          client_id: folder.client_id, parent_id: folder.id, name: d.name, drive_id: d.id, drive_name: d.name, synced_at: now,
        });
        if (!error) changed++;
      }
    }
  }
  // files that are (now) inside this folder in Drive
  if (driveFiles.length) {
    const { data: known } = await a.from('storage_files').select('*').in('drive_id', driveFiles.map((d) => d.id));
    const byDrive = new Map((known ?? []).map((k: FileRow) => [k.drive_id, k]));
    for (const d of driveFiles) {
      seen.add(d.id);
      const k = byDrive.get(d.id);
      const meta = { name: d.name, mime_type: d.mimeType, size_bytes: d.size ? Number(d.size) : null, md5: d.md5Checksum ?? null, modified_at: d.modifiedTime ?? now, synced_at: now };
      if (k) {
        if (k.folder_id !== folder.id || k.name !== d.name || k.size_bytes !== meta.size_bytes) {
          await a.from('storage_files').update({ ...meta, folder_id: folder.id, client_id: folder.client_id }).eq('id', k.id);
          changed++;
        }
      } else {
        const uploader = d.appProperties?.nthliftUploader;
        await a.from('storage_files').upsert({
          ...meta, client_id: folder.client_id, folder_id: folder.id, drive_id: d.id,
          uploaded_by: uploader && /^[0-9a-f-]{36}$/.test(uploader) ? uploader : null, created_at: d.createdTime ?? now,
        }, { onConflict: 'drive_id' });
        changed++;
      }
    }
  }
  // items the app thinks are here but Drive doesn't: moved elsewhere, or deleted in Drive
  const gone = [...(dbFolders ?? []).filter((f: FolderRow) => f.drive_id && !seen.has(f.drive_id)).map((f: FolderRow) => ({ kind: 'folder' as const, row: f })),
    ...(dbFiles ?? []).filter((f: FileRow) => !seen.has(f.drive_id)).map((f: FileRow) => ({ kind: 'file' as const, row: f }))];
  for (const g of gone) {
    const d: DriveItem | null = await driveGet(g.row.drive_id!).catch(() => null);
    const newParent = d && !d.trashed ? d.parents?.[0] : null;
    const { data: dest } = newParent
      ? await a.from('storage_folders').select('*').eq('drive_id', newParent).maybeSingle()
      : { data: null };
    if (d && !d.trashed && dest) {
      if (g.kind === 'folder') await a.rpc('storage_move_folder', { p_folder: g.row.id, p_parent: dest.id });
      else await a.from('storage_files').update({ folder_id: dest.id, client_id: dest.client_id, name: d.name }).eq('id', g.row.id);
    } else {
      // deleted in Drive, or moved out of NthLift Storage: it no longer belongs in the app
      await a.from(g.kind === 'folder' ? 'storage_folders' : 'storage_files').delete().eq('id', g.row.id);
      await log(folder.client_id, null, d && !d.trashed ? 'removed_moved_out_in_drive' : 'removed_deleted_in_drive', g.kind, g.row.name);
    }
    changed++;
  }
  await a.from('storage_folders').update({ synced_at: now }).eq('id', folder.id);
  return { changed };
}

/* ------------------------------------------------------------------ access management */
export async function setAccess(userId: string, clientId: string, profileId: string, level: 'viewer' | 'editor' | null) {
  await requireLevel(clientId, userId, 'manager');
  const a = admin();
  const { data: person } = await a.from('profiles').select('full_name').eq('id', profileId).maybeSingle();
  if (!person) throw new StorageError('That person no longer exists.', 404);
  if (level) {
    const { error } = await a.from('storage_access').upsert({ client_id: clientId, profile_id: profileId, level, granted_by: userId, granted_at: new Date().toISOString() });
    if (error) throw error;
  } else {
    await a.from('storage_access').delete().eq('client_id', clientId).eq('profile_id', profileId);
  }
  await log(clientId, userId, level ? `access_${level}` : 'access_removed', 'access', person.full_name);
}
