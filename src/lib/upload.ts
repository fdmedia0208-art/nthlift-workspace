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
 * Uploads a file straight from the browser to Supabase Storage (bucket: task-files).
 * Storage RLS only accepts paths under a task the user can see.
 */
export async function uploadTaskFile(taskId: string, section: string, file: File, maxMb = 500): Promise<UploadedFile> {
  if (file.size > maxMb * 1024 * 1024) {
    throw new Error(`${file.name} is larger than ${maxMb} MB. Share large videos as a Google Drive / Dropbox / OneDrive link instead.`);
  }
  const supabase = createClient();
  const path = `${taskId}/${section}/${crypto.randomUUID().slice(0, 8)}-${sanitizeFileName(file.name)}`;
  const { error } = await supabase.storage.from('task-files').upload(path, file, {
    cacheControl: '3600', upsert: false, contentType: file.type || 'application/octet-stream',
  });
  if (error) throw new Error(`${file.name}: ${error.message}`);
  return { kind: 'file', file_name: file.name, storage_path: path, mime_type: file.type || null, size_bytes: file.size };
}

export async function uploadBrandingImage(prefix: string, file: File): Promise<string> {
  if (file.size > 5 * 1024 * 1024) throw new Error('Logo must be under 5 MB');
  const supabase = createClient();
  const path = `${prefix}/${crypto.randomUUID().slice(0, 8)}-${sanitizeFileName(file.name)}`;
  const { error } = await supabase.storage.from('branding').upload(path, file, { upsert: false, contentType: file.type });
  if (error) throw new Error(error.message);
  return supabase.storage.from('branding').getPublicUrl(path).data.publicUrl;
}
