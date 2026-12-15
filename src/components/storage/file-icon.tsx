import { File, FileArchive, FileAudio, FileCode, FileImage, FileSpreadsheet, FileText, FileType, FileVideo, Folder, Presentation } from 'lucide-react';
import { cn } from '@/lib/utils';

export type FileKind = 'folder' | 'image' | 'video' | 'audio' | 'pdf' | 'doc' | 'sheet' | 'slides' | 'zip' | 'design' | 'code' | 'text' | 'other';

export function fileKind(name: string, mime?: string | null): FileKind {
  const m = (mime ?? '').toLowerCase();
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (m === 'application/vnd.google-apps.folder') return 'folder';
  if (['psd', 'ai', 'indd', 'fig', 'xd', 'sketch', 'eps', 'aep', 'prproj', 'otf', 'ttf', 'woff', 'woff2'].includes(ext)) return 'design';
  if (m.startsWith('image/') || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'avif', 'bmp', 'svg', 'tif', 'tiff'].includes(ext)) return 'image';
  if (m.startsWith('video/') || ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v', 'wmv'].includes(ext)) return 'video';
  if (m.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'].includes(ext)) return 'audio';
  if (m === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (['doc', 'docx', 'odt', 'rtf', 'pages'].includes(ext) || m.includes('wordprocessing') || m === 'application/msword') return 'doc';
  if (['xls', 'xlsx', 'csv', 'ods', 'numbers'].includes(ext) || m.includes('spreadsheet') || m === 'text/csv') return 'sheet';
  if (['ppt', 'pptx', 'key', 'odp'].includes(ext) || m.includes('presentation')) return 'slides';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext) || m.includes('zip') || m.includes('compressed')) return 'zip';
  if (['psd', 'ai', 'indd', 'fig', 'xd', 'sketch', 'eps', 'aep', 'prproj', 'otf', 'ttf', 'woff', 'woff2'].includes(ext)) return 'design';
  if (['json', 'html', 'css', 'xml'].includes(ext)) return 'code';
  if (m.startsWith('text/') || ['txt', 'md'].includes(ext)) return 'text';
  return 'other';
}

export const KIND_LABEL: Record<FileKind, string> = {
  folder: 'Folder', image: 'Image', video: 'Video', audio: 'Audio', pdf: 'PDF', doc: 'Document', sheet: 'Spreadsheet',
  slides: 'Presentation', zip: 'Archive', design: 'Design file', code: 'Code', text: 'Text', other: 'File',
};

const STYLE: Record<FileKind, { Icon: typeof File; color: string; bg: string }> = {
  folder: { Icon: Folder, color: 'text-amber-500', bg: 'bg-amber-50' },
  image: { Icon: FileImage, color: 'text-emerald-600', bg: 'bg-emerald-50' },
  video: { Icon: FileVideo, color: 'text-red-600', bg: 'bg-red-50' },
  audio: { Icon: FileAudio, color: 'text-purple-600', bg: 'bg-purple-50' },
  pdf: { Icon: FileText, color: 'text-rose-600', bg: 'bg-rose-50' },
  doc: { Icon: FileType, color: 'text-blue-600', bg: 'bg-blue-50' },
  sheet: { Icon: FileSpreadsheet, color: 'text-green-700', bg: 'bg-green-50' },
  slides: { Icon: Presentation, color: 'text-orange-600', bg: 'bg-orange-50' },
  zip: { Icon: FileArchive, color: 'text-yellow-700', bg: 'bg-yellow-50' },
  design: { Icon: FileImage, color: 'text-fuchsia-600', bg: 'bg-fuchsia-50' },
  code: { Icon: FileCode, color: 'text-slate-600', bg: 'bg-slate-100' },
  text: { Icon: FileText, color: 'text-slate-600', bg: 'bg-slate-100' },
  other: { Icon: File, color: 'text-slate-500', bg: 'bg-slate-100' },
};

export function FileIcon({ kind, className, boxed }: { kind: FileKind; className?: string; boxed?: boolean }) {
  const { Icon, color, bg } = STYLE[kind];
  const icon = <Icon className={cn('h-5 w-5', color, kind === 'folder' && 'fill-amber-400/30', className)} />;
  return boxed ? <span className={cn('inline-flex items-center justify-center rounded-lg', bg)}>{icon}</span> : icon;
}
