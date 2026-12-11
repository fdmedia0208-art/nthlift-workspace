'use client';
import { createClient } from './supabase/client';
import { sanitizeFileName } from './utils';

export interface UploadedFile {
  kind: 'file';
  file_name: string;
  storage_path: string;
  mime_type: string | null;
  size_bytes: number;
}

/**
 * Uploads a task file straight from the browser.
 * - If Google Drive storage is connected: to the company Drive (NthLift Workspace / Client / Task),
 *   up to 5 GB, never through our server.
 * - Otherwise: to Supabase Storage (bucket task-files), subject to the plan's size limit.
 * Storage paths always start with the task id, so the database checks still apply.
 */
export async function uploadTaskFile(
  taskId: string, section: string, file: File, maxMb = 500, onProgress?: (fraction: number) => void,
): Promise<UploadedFile> {
  const drive = await tryDriveUpload(taskId, section, file, onProgress);
  if (drive) return drive;

  if (file.size > maxMb * 1024 * 1024) {
    throw new Error(`${file.name} is larger than ${maxMb} MB. Share large videos as a Google Drive / Dropbox / OneDrive link instead.`);
  }
  const supabase = createClient();
  const path = `${taskId}/${section}/${crypto.randomUUID().slice(0, 8)}-${sanitizeFileName(file.name)}`;
  const { error } = await supabase.storage.from('task-files').upload(path, file, {
    cacheControl: '3600', upsert: false, contentType: file.type || 'application/octet-stream',
  });
  if (error) throw new Error(`${file.name}: ${error.message}`);
  onProgress?.(1);
  return { kind: 'file', file_name: file.name, storage_path: path, mime_type: file.type || null, size_bytes: file.size };
}

/** Returns null when Drive storage is switched off (caller falls back to Supabase). */
async function tryDriveUpload(taskId: string, section: string, file: File, onProgress?: (f: number) => void): Promise<UploadedFile | null> {
  const res = await fetch('/api/files/upload-session', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ taskId, section, name: file.name, type: file.type, size: file.size }),
  });
  const j = await res.json().catch(() => ({}));
  if (res.status === 409 && j.error === 'drive_off') return null;
  if (!res.ok || !j.uploadUrl) throw new Error(`${file.name}: ${j.error || 'Could not start the upload'}`);

  const driveFile = await new Promise<{ id: string; mimeType?: string }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', j.uploadUrl);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try { resolve(JSON.parse(xhr.responseText)); } catch { reject(new Error(`${file.name}: unexpected reply from Google Drive`)); }
      } else reject(new Error(`${file.name}: Google Drive upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error(`${file.name}: upload interrupted — check the connection and try again`));
    xhr.send(file);
  });
  onProgress?.(1);
  return {
    kind: 'file',
    file_name: file.name,
    storage_path: `${taskId}/gdrive/${driveFile.id}/${sanitizeFileName(file.name)}`,
    mime_type: file.type || driveFile.mimeType || null,
    size_bytes: file.size,
  };
}

export async function uploadBrandingImage(prefix: string, file: File): Promise<string> {
  if (file.size > 5 * 1024 * 1024) throw new Error('Logo must be under 5 MB');
  const supabase = createClient();
  const path = `${prefix}/${crypto.randomUUID().slice(0, 8)}-${sanitizeFileName(file.name)}`;
  const { error } = await supabase.storage.from('branding').upload(path, file, { upsert: false, contentType: file.type });
  if (error) throw new Error(error.message);
  return supabase.storage.from('branding').getPublicUrl(path).data.publicUrl;
}
