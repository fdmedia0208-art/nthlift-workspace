import {
  Clapperboard, GalleryHorizontal, Image as ImageIcon, FileText, Megaphone, Video, PanelsTopLeft, Share2, Shapes, Square,
  CalendarClock, AlertTriangle, CheckCircle2, type LucideIcon,
} from 'lucide-react';
import { Badge } from './ui/primitives';
import { PRIORITY_META, STATUS_META } from '@/lib/constants';
import { DEADLINE_STYLE, deadlineState, fmtShort } from '@/lib/dates';
import type { TaskPriority, TaskStatus } from '@/lib/types';
import { cn } from '@/lib/utils';

const ICONS: Record<string, LucideIcon> = {
  clapperboard: Clapperboard, 'gallery-horizontal': GalleryHorizontal, image: ImageIcon, 'file-text': FileText,
  megaphone: Megaphone, video: Video, 'panels-top-left': PanelsTopLeft, 'share-2': Share2, shapes: Shapes, square: Square,
};
export const CATEGORY_ICON_NAMES = Object.keys(ICONS);

export function CategoryIcon({ icon, color, className }: { icon?: string; color?: string; className?: string }) {
  const Icon = ICONS[icon ?? 'square'] ?? Square;
  return <Icon className={cn('h-4 w-4', className)} style={{ color }} />;
}

export function StatusBadge({ status, labels, className }: { status: TaskStatus; labels?: Partial<Record<TaskStatus, string>>; className?: string }) {
  const m = STATUS_META[status];
  return (
    <Badge className={cn(m.badge, className)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', m.dot)} />
      {labels?.[status] || m.label}
    </Badge>
  );
}

export function PriorityBadge({ priority, labels, className }: { priority: TaskPriority; labels?: Partial<Record<TaskPriority, string>>; className?: string }) {
  const m = PRIORITY_META[priority];
  return (
    <Badge className={cn(m.badge, className)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', m.dot)} />
      {labels?.[priority] || m.label}
    </Badge>
  );
}

export function CategoryBadge({ category }: { category: { name: string; color: string; icon: string } | null }) {
  if (!category) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
      <CategoryIcon icon={category.icon} color={category.color} className="h-3.5 w-3.5" />
      {category.name}
    </span>
  );
}

export function DeadlineBadge({ deadline, status, tz, className }: { deadline: string | null; status: TaskStatus; tz: string; className?: string }) {
  const state = deadlineState(deadline, status, tz);
  if (state === 'none') return <span className="text-xs text-slate-400">No deadline</span>;
  const Icon = state === 'overdue' ? AlertTriangle : state === 'done' ? CheckCircle2 : CalendarClock;
  return (
    <Badge className={cn(DEADLINE_STYLE[state], className)}>
      <Icon className="h-3 w-3" />
      {state === 'overdue' ? 'Overdue · ' : ''}
      {fmtShort(deadline, tz)}
    </Badge>
  );
}
