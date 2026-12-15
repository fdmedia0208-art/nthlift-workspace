import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Google Drive file storage (one connected Google account, scope drive.file — the app can only
 * see files it created itself). Files are private; the app streams them to people who can see the task.
 */

const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file', 'openid', 'email'];
const FOLDER = 'application/vnd.google-apps.folder';

/** storage_path of a Drive-stored attachment: '<task>/gdrive/<fileId>/<name>' */
const DRIVE_PATH = /^([0-9a-f-]{36})\/gdrive\/([A-Za-z0-9_-]{10,})\//;
export function parseDrivePath(path: string | null | undefined) {
  const m = path ? DRIVE_PATH.exec(path) : null;
  return m ? { taskId: m[1], fileId: m[2] } : null;
}

/** Keys from Vercel, with any accidental spaces / line breaks from pasting removed */
export const googleClientId = () => (process.env.GOOGLE_CLIENT_ID ?? '').trim();
export const googleClientSecret = () => (process.env.GOOGLE_CLIENT_SECRET ?? '').trim();

export function googleOAuthConfigured() {
  return !!googleClientId() && !!googleClientSecret();
}

export class DriveNotConnected extends Error {
  constructor(msg = 'Google Drive is not connected') { super(msg); }
}

/* ------------------------------------------------------------------ auth */
let cached: { token: string; exp: number } | null = null;

async function credentials() {
  const admin = createAdminClient();
  if (!admin) throw new DriveNotConnected('Server is missing SUPABASE_SERVICE_ROLE_KEY');
  const { data, error } = await admin.rpc('get_google_drive_credentials');
  if (error) throw new Error(error.message);
  const c = (data ?? {}) as { refresh_token?: string | null; root_folder?: string | null; email?: string | null };
  if (!c.refresh_token || !c.root_folder) throw new DriveNotConnected();
  return { admin, refreshToken: c.refresh_token, rootFolder: c.root_folder };
}

export async function exchangeCode(code: string, redirectUri: string) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, redirect_uri: redirectUri, grant_type: 'authorization_code',
      client_id: googleClientId(), client_secret: googleClientSecret(),
    }),
  });
  const j = await r.json();
  if (!r.ok) {
    if (j.error === 'invalid_client') throw new Error('invalid_client: Google did not accept the Client ID / Client secret saved in Vercel');
    throw new Error(`${j.error ?? 'error'}: ${j.error_description || 'Google sign-in failed'}`);
  }
  return j as { access_token: string; refresh_token?: string; expires_in: number; id_token?: string; scope?: string };
}

export async function accessToken(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  if (!googleOAuthConfigured()) throw new DriveNotConnected('GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not set on the server');
  const { refreshToken } = await credentials();
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken, grant_type: 'refresh_token',
      client_id: googleClientId(), client_secret: googleClientSecret(),
    }),
  });
  const j = await r.json();
  if (!r.ok) {
    if (j.error === 'invalid_grant') throw new DriveNotConnected('Google Drive access was revoked or expired — reconnect it in Settings → Integrations');
    throw new Error(j.error_description || j.error || 'Could not reach Google Drive');
  }
  cached = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return cached.token;
}

async function api(path: string, init: RequestInit = {}, token?: string) {
  const t = token ?? await accessToken();
  const r = await fetch(path.startsWith('http') ? path : `${DRIVE}${path}`, {
    ...init, headers: { Authorization: `Bearer ${t}`, ...(init.headers ?? {}) },
  });
  return r;
}

/* ------------------------------------------------------------------ folders */
async function createFolder(name: string, parent: string | null, token?: string) {
  const r = await api('/files?fields=id', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}) }),
  }, token);
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || 'Could not create a Drive folder');
  return j.id as string;
}

/** "Anyone with the link can view" on a folder — everything inside inherits it (view/download only). */
export async function shareWithLink(folderId: string, token?: string) {
  const r = await api(`/files/${folderId}/permissions?fields=id`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'anyone', role: 'reader', allowFileDiscovery: false }),
  }, token);
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error?.message || 'Could not set link sharing on the Drive folder');
  }
}

/** Root folder created right after connecting (the token is passed in directly). */
export async function createRootFolder(token: string) {
  return createFolder('NthLift Workspace', null, token);
}

async function folderExists(id: string) {
  const r = await api(`/files/${id}?fields=id,trashed`);
  if (!r.ok) return false;
  const j = await r.json();
  return !j.trashed;
}

const cleanName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled';

/** NthLift Workspace / <Client> / #<number> <title>  — created on first upload, then reused. */
export async function taskFolder(task: { id: string; task_number: number; title: string; client_id: string | null; client_name: string | null }) {
  const { admin, rootFolder } = await credentials();
  const get = async (key: string) => (await admin.from('drive_folders').select('folder_id').eq('key', key).maybeSingle()).data?.folder_id as string | undefined;
  const put = async (key: string, id: string) => { await admin.from('drive_folders').upsert({ key, folder_id: id }); };

  const taskKey = `task:${task.id}`;
  const existing = await get(taskKey);
  if (existing && await folderExists(existing)) return existing;

  const root = await ensureRoot(admin, rootFolder);

  const clientKey = task.client_id ? `client:${task.client_id}` : 'client:none';
  let clientFolder = await get(clientKey);
  if (!clientFolder || !(await folderExists(clientFolder))) {
    clientFolder = await createFolder(cleanName(task.client_name ?? 'No client'), root);
    await put(clientKey, clientFolder);
  }
  const folder = await createFolder(cleanName(`#${task.task_number} ${task.title}`), clientFolder);
  await put(taskKey, folder);
  return folder;
}

type Admin = Awaited<ReturnType<typeof credentials>>['admin'];

/** The "NthLift Workspace" folder — recreated if it was deleted, and shared by link once. */
async function ensureRoot(admin: Admin, rootFolder: string) {
  const get = async (key: string) => (await admin.from('drive_folders').select('folder_id').eq('key', key).maybeSingle()).data?.folder_id as string | undefined;
  const put = async (key: string, id: string) => { await admin.from('drive_folders').upsert({ key, folder_id: id }); };
  let root = rootFolder;
  if (!(await folderExists(root))) { root = await createFolder('NthLift Workspace', null); await put('root', root); await admin.from('drive_folders').delete().eq('key', 'root:shared'); }
  // Team opens files straight in Google Drive: share the whole workspace folder by link (once)
  if (!(await get('root:shared'))) {
    try { await shareWithLink(root); await put('root:shared', root); } catch (e) { console.error('Drive link sharing failed', e); }
  }
  return root;
}

/** NthLift Workspace / Team Chat / <#channel or Direct messages> — for chat voice notes. */
export async function chatFolder(channel: { id: string; kind: string; name: string | null }) {
  const { admin, rootFolder } = await credentials();
  const get = async (key: string) => (await admin.from('drive_folders').select('folder_id').eq('key', key).maybeSingle()).data?.folder_id as string | undefined;
  const put = async (key: string, id: string) => { await admin.from('drive_folders').upsert({ key, folder_id: id }); };

  const key = `chat:${channel.id}`;
  const existing = await get(key);
  if (existing && await folderExists(existing)) return existing;

  const root = await ensureRoot(admin, rootFolder);
  let chatRoot = await get('chat');
  if (!chatRoot || !(await folderExists(chatRoot))) { chatRoot = await createFolder('Team Chat', root); await put('chat', chatRoot); }
  const label = channel.kind === 'dm' ? `Direct message ${channel.id.slice(0, 8)}` : `#${channel.name ?? 'channel'}`;
  const folder = await createFolder(cleanName(label), chatRoot);
  await put(key, folder);
  return folder;
}

/* ------------------------------------------------------------------ files */
/** Starts a resumable upload; the browser then sends the file straight to Google. */
export async function startResumableUpload(opts: {
  folderId: string; name: string; mimeType: string; size: number; origin: string;
  taskId?: string; section?: string; chatChannelId?: string;
}) {
  const appProperties: Record<string, string> = opts.chatChannelId
    ? { nthliftChat: opts.chatChannelId }
    : { nthliftTask: opts.taskId ?? '', nthliftSection: opts.section ?? '' };
  const r = await api(`${UPLOAD}/files?uploadType=resumable&fields=id,name,mimeType,size`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': opts.mimeType || 'application/octet-stream',
      'X-Upload-Content-Length': String(opts.size),
      Origin: opts.origin,   // lets the browser upload to the session URL (CORS)
    },
    body: JSON.stringify({
      name: cleanName(opts.name).slice(0, 200) || 'file',
      parents: [opts.folderId],
      appProperties,
    }),
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error?.message || `Google Drive refused the upload (${r.status})`);
  }
  const url = r.headers.get('location');
  if (!url) throw new Error('Google Drive did not return an upload link');
  return url;
}

export async function fileMeta(fileId: string) {
  const r = await api(`/files/${fileId}?fields=id,name,mimeType,size,trashed,appProperties`);
  if (!r.ok) return null;
  return await r.json() as { id: string; name: string; mimeType: string; size?: string; trashed: boolean; appProperties?: Record<string, string> };
}

/** Streams file bytes (supports Range so videos can be skipped through). */
export async function fetchFileContent(fileId: string, range?: string | null) {
  return api(`/files/${fileId}?alt=media`, { headers: range ? { Range: range } : {} });
}

export async function trashFile(fileId: string) {
  try { await api(`/files/${fileId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); }
  catch { /* best effort */ }
}

export async function trashTaskFolder(taskId: string) {
  try {
    const { admin } = await credentials();
    const { data } = await admin.from('drive_folders').select('folder_id').eq('key', `task:${taskId}`).maybeSingle();
    if (data?.folder_id) {
      await trashFile(data.folder_id);
      await admin.from('drive_folders').delete().eq('key', `task:${taskId}`);
    }
  } catch { /* Drive not connected or unreachable — nothing to clean up */ }
}

/** Makes sure the workspace folder is shared by link (runs once; safe to call often). */
export async function ensureWorkspaceShared() {
  const { admin, rootFolder } = await credentials();
  const { data } = await admin.from('drive_folders').select('folder_id').eq('key', 'root:shared').maybeSingle();
  if (data?.folder_id === rootFolder) return true;
  await shareWithLink(rootFolder);
  await admin.from('drive_folders').upsert({ key: 'root:shared', folder_id: rootFolder });
  return true;
}
