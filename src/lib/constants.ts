import type { TaskPriority, TaskStatus } from './types';

/** Per-file limit when uploads go to Google Drive */
export const DRIVE_MAX_UPLOAD_MB = 5 * 1024;

export const STATUSES: TaskStatus[] = [
  'draft', 'assigned', 'acknowledged', 'in_progress', 'internal_review',
  'revision_required', 'resubmitted', 'approved', 'completed',
];

export const OPEN_STATUSES: TaskStatus[] = [
  'assigned', 'acknowledged', 'in_progress', 'internal_review', 'revision_required', 'resubmitted',
];
export const DONE_STATUSES: TaskStatus[] = ['approved', 'completed'];
export const REVIEW_STATUSES: TaskStatus[] = ['internal_review', 'resubmitted'];

/** Four simple groups for monitoring: Pending → In Progress → Under Review → Completed */
export type StatusGroup = 'pending' | 'progress' | 'review' | 'completed';
export const STATUS_GROUPS: Record<StatusGroup, { label: string; statuses: TaskStatus[]; badge: string; hex: string }> = {
  pending: { label: 'Pending', statuses: ['assigned', 'acknowledged'], badge: 'bg-sky-50 text-sky-700 ring-sky-200', hex: '#0EA5E9' },
  progress: { label: 'In Progress', statuses: ['in_progress', 'revision_required'], badge: 'bg-blue-50 text-blue-700 ring-blue-200', hex: '#2563EB' },
  review: { label: 'Under Review', statuses: ['internal_review', 'resubmitted'], badge: 'bg-amber-50 text-amber-800 ring-amber-200', hex: '#F59E0B' },
  completed: { label: 'Completed', statuses: ['approved', 'completed'], badge: 'bg-green-50 text-green-800 ring-green-200', hex: '#16A34A' },
};
export function statusGroup(s: TaskStatus): StatusGroup | null {
  for (const [k, g] of Object.entries(STATUS_GROUPS)) if (g.statuses.includes(s)) return k as StatusGroup;
  return null;
}

export const STATUS_META: Record<TaskStatus, { label: string; badge: string; dot: string; hex: string }> = {
  draft: { label: 'Draft', badge: 'bg-slate-100 text-slate-600 ring-slate-200', dot: 'bg-slate-400', hex: '#94A3B8' },
  assigned: { label: 'Assigned', badge: 'bg-sky-50 text-sky-700 ring-sky-200', dot: 'bg-sky-500', hex: '#0EA5E9' },
  acknowledged: { label: 'Acknowledged', badge: 'bg-indigo-50 text-indigo-700 ring-indigo-200', dot: 'bg-indigo-500', hex: '#6366F1' },
  in_progress: { label: 'In Progress', badge: 'bg-blue-50 text-blue-700 ring-blue-200', dot: 'bg-blue-600', hex: '#2563EB' },
  internal_review: { label: 'Internal Review', badge: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500', hex: '#F59E0B' },
  revision_required: { label: 'Revision Required', badge: 'bg-orange-50 text-orange-700 ring-orange-200', dot: 'bg-orange-500', hex: '#F97316' },
  resubmitted: { label: 'Resubmitted', badge: 'bg-violet-50 text-violet-700 ring-violet-200', dot: 'bg-violet-500', hex: '#8B5CF6' },
  approved: { label: 'Approved', badge: 'bg-emerald-50 text-emerald-700 ring-emerald-200', dot: 'bg-emerald-500', hex: '#10B981' },
  completed: { label: 'Completed', badge: 'bg-green-50 text-green-800 ring-green-200', dot: 'bg-green-600', hex: '#16A34A' },
};

export const PRIORITIES: TaskPriority[] = ['low', 'normal', 'high', 'urgent'];
export const PRIORITY_META: Record<TaskPriority, { label: string; badge: string; dot: string; rank: number }> = {
  low: { label: 'Low', badge: 'bg-slate-50 text-slate-600 ring-slate-200', dot: 'bg-slate-400', rank: 0 },
  normal: { label: 'Normal', badge: 'bg-white text-slate-700 ring-slate-200', dot: 'bg-sky-500', rank: 1 },
  high: { label: 'High', badge: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500', rank: 2 },
  urgent: { label: 'Urgent', badge: 'bg-red-50 text-red-700 ring-red-200', dot: 'bg-red-600', rank: 3 },
};

export const ROLE_LABELS: Record<string, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin / PM',
  team_lead: 'Team Lead',
  employee: 'Employee',
};

export const NOTIFICATION_TYPES: { type: string; label: string; audience: 'employee' | 'manager' | 'all' }[] = [
  { type: 'task.assigned', label: 'New task assigned', audience: 'employee' },
  { type: 'deadline.changed', label: 'Deadline changed', audience: 'employee' },
  { type: 'task.urgent', label: 'Task marked urgent', audience: 'employee' },
  { type: 'feedback.added', label: 'Feedback added', audience: 'employee' },
  { type: 'revision.requested', label: 'Revision requested', audience: 'employee' },
  { type: 'task.approved', label: 'Task approved', audience: 'employee' },
  { type: 'task.reassigned', label: 'Task reassigned', audience: 'employee' },
  { type: 'deadline.reminder', label: 'Deadline reminders (24h)', audience: 'employee' },
  { type: 'work.submitted', label: 'Work submitted for review', audience: 'manager' },
  { type: 'task.overdue', label: 'Task overdue', audience: 'all' },
  { type: 'task.completed', label: 'Task completed', audience: 'manager' },
  { type: 'clarification.requested', label: 'Clarification requested', audience: 'manager' },
  { type: 'comment.mention', label: '@mentions', audience: 'all' },
  { type: 'comment.reply', label: 'Replies to my comments', audience: 'all' },
  { type: 'chat.dm', label: 'Team Chat: direct messages', audience: 'all' },
  { type: 'chat.mention', label: 'Team Chat: @mentions in channels', audience: 'all' },
];

export const ACTIVITY_LABELS: Record<string, string> = {
  'task.created': 'created the task',
  'task.assigned': 'assigned the task',
  'assignee.added': 'added an assignee',
  'assignee.removed': 'removed an assignee',
  'task.reassigned': 'reassigned the task',
  'status.changed': 'changed status',
  'status.note': 'added a status note',
  'task.updated': 'updated the task',
  'comment.added': 'commented',
  'feedback.added': 'added feedback',
  'clarification.requested': 'requested clarification',
  'revision.feedback': 'wrote revision feedback',
  'file.uploaded': 'uploaded a file',
  'link.added': 'added a link',
  'file.removed': 'removed a file',
  'work.submitted': 'submitted work',
  'revision.requested': 'requested a revision',
  'task.approved': 'approved the work',
  'task.overdue': 'Task became overdue',
  'client.created': 'created a client',
};

export const FEEDBACK_SUGGESTIONS = [
  'Change background music',
  'Correct typography',
  'Improve the opening hook',
  'Adjust color grading',
  'Replace the footage',
  'Correct spelling',
];

export const ACCEPTED_FILE_TYPES =
  '.mp4,.mov,.m4v,.webm,.jpg,.jpeg,.png,.gif,.webp,.svg,.pdf,.psd,.ai,.eps,.zip,.rar,.7z,.docx,.doc,.pptx,.xlsx,.txt,.srt,.mp3,.wav,.aep,.prproj,.fig,.indd';

export const PAGE_SIZE = 25;
