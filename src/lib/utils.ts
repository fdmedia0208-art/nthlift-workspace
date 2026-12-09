import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function initials(name?: string | null) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function formatBytes(bytes?: number | null) {
  if (!bytes && bytes !== 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
}

export function errorMessage(e: unknown): string {
  if (!e) return 'Something went wrong';
  if (typeof e === 'string') return e;
  if (typeof e === 'object' && e && 'message' in e) return String((e as { message: unknown }).message);
  return 'Something went wrong';
}

/** Turns Postgres / PostgREST errors into readable messages. */
export function friendlyDbError(e: { message?: string; code?: string } | null | undefined): string {
  if (!e) return 'Something went wrong';
  if (e.code === '23505') return 'That already exists.';
  if (e.code === '42501' && e.message?.includes('row-level security')) return 'You do not have permission to do that.';
  return e.message ?? 'Something went wrong';
}

export function safeUrl(url?: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.startsWith('http') ? url : `https://${url}`);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export function linkHost(url?: string | null) {
  try { return url ? new URL(url).hostname.replace(/^www\./, '') : ''; } catch { return ''; }
}

export function linkProvider(url?: string | null): string {
  const h = linkHost(url);
  if (h.includes('drive.google') || h.includes('docs.google')) return 'Google Drive';
  if (h.includes('dropbox')) return 'Dropbox';
  if (h.includes('onedrive') || h.includes('sharepoint') || h.includes('1drv')) return 'OneDrive';
  if (h.includes('frame.io')) return 'Frame.io';
  if (h.includes('wetransfer')) return 'WeTransfer';
  if (h.includes('youtube') || h.includes('youtu.be')) return 'YouTube';
  if (h.includes('instagram')) return 'Instagram';
  if (h.includes('tiktok')) return 'TikTok';
  if (h.includes('pinterest') || h.includes('pin.it')) return 'Pinterest';
  if (h.includes('behance')) return 'Behance';
  if (h.includes('figma')) return 'Figma';
  if (h.includes('canva')) return 'Canva';
  return h.replace(/^www\./, '') || 'Link';
}

export function sanitizeFileName(name: string) {
  return name.normalize('NFKD').replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_').slice(-120);
}

export function toCsv(rows: (string | number | null | undefined)[][]) {
  return rows
    .map((r) => r.map((c) => {
      const s = c === null || c === undefined ? '' : String(c);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(','))
    .join('\n');
}

/** "+971 50 123 4567" / "00971501234567" -> "+971501234567"; null if it doesn't look international. */
export function normalizePhone(input?: string | null): string | null {
  if (!input) return null;
  let d = input.trim().replace(/[^\d+]/g, '');
  if (d.startsWith('00')) d = `+${d.slice(2)}`;
  if (!d.startsWith('+')) return null;
  const digits = d.slice(1).replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
}

/** wa.me link that opens WhatsApp with a ready-to-send message (free, sent from the user's own WhatsApp). */
export function whatsappLink(phone: string | null | undefined, text: string): string | null {
  const p = normalizePhone(phone);
  if (!p) return null;
  return `https://wa.me/${p.slice(1)}?text=${encodeURIComponent(text)}`;
}
