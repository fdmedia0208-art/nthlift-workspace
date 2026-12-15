export type TaskStatus =
  | 'draft' | 'assigned' | 'acknowledged' | 'in_progress' | 'internal_review'
  | 'revision_required' | 'resubmitted' | 'approved' | 'completed';

export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';
export type AttachmentSection = 'project' | 'reference' | 'working' | 'final' | 'revision';
export type SubmissionStatus = 'pending' | 'approved' | 'revision_requested' | 'superseded';

export type PermissionKey =
  | 'users.manage' | 'permissions.manage' | 'settings.manage' | 'activity.view'
  | 'categories.manage' | 'templates.manage' | 'clients.manage'
  | 'tasks.create' | 'tasks.assign' | 'tasks.reassign' | 'tasks.edit_any' | 'tasks.delete'
  | 'tasks.view_all' | 'tasks.view_team' | 'reviews.approve' | 'reports.view' | 'team.view_workload'
  | 'storage.manage' | 'storage.view_all';

export interface FieldDef {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'select' | 'url' | 'date';
  options?: string[];
  placeholder?: string;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  phone: string | null;
  job_title: string | null;
  role_id: string;
  is_active: boolean;
  weekly_capacity_hours: number | null;
  notification_prefs: { in_app?: boolean; email?: boolean; types?: Record<string, boolean> };
  created_at: string;
}

export interface CompanySettings {
  company_name: string;
  logo_url: string | null;
  primary_color: string;
  accent_color: string;
  timezone: string;
  auto_complete_on_approval: boolean;
  email_notifications_enabled: boolean;
  default_weekly_capacity_hours: number;
  status_labels: Partial<Record<TaskStatus, string>>;
  priority_labels: Partial<Record<TaskPriority, string>>;
  max_upload_mb: number;
  /** Task uploads go to the connected Google Drive */
  drive_enabled?: boolean;
  drive_account_email?: string | null;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  icon: string;
  color: string;
  field_schema: FieldDef[];
  estimated_hours: number;
  complexity_weight: number;
  sort_order: number;
  is_active: boolean;
  is_system: boolean;
}

export interface Client {
  id: string;
  name: string;
  logo_url: string | null;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  description: string | null;
  account_manager_id: string | null;
  brand_guidelines: string | null;
  brand_guidelines_url: string | null;
  reference_folder_url: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
}

export interface Template {
  id: string;
  name: string;
  category_id: string;
  client_id: string | null;
  title: string;
  priority: TaskPriority;
  instructions: string | null;
  custom_fields: Record<string, string>;
  default_due_days: number | null;
}

export interface PersonLite { id: string; full_name: string; avatar_url: string | null; job_title?: string | null }

export interface TaskListItem {
  id: string;
  task_number: number;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  deadline: string | null;
  created_at: string;
  revision_count: number;
  /** when the task was given to the assignee (never changes) */
  assigned_at?: string | null;
  completed_at?: string | null;
  client: { id: string; name: string; logo_url: string | null } | null;
  category: { id: string; name: string; color: string; icon: string; slug: string } | null;
  assignees: { is_primary: boolean; profile: PersonLite | null }[];
  assigner: PersonLite | null;
  /** Reference links added when the task was assigned (filled in by listTasks) */
  reference_links?: { url: string; name: string }[];
  /** Project file links (raw photos / videos to work from) */
  project_links?: { url: string; name: string }[];
}

export interface Attachment {
  id: string;
  task_id: string;
  section: AttachmentSection;
  kind: 'file' | 'link';
  file_name: string;
  storage_path: string | null;
  external_url: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  submission_id: string | null;
  comment_id?: string | null;
  /** voice notes: length in ms and waveform bar heights (0–100) */
  duration_ms?: number | null;
  waveform?: number[] | null;
  created_at: string;
  uploader: PersonLite | null;
}

export interface Submission {
  id: string;
  task_id: string;
  version_number: number;
  label: string;
  notes: string | null;
  status: SubmissionStatus;
  is_locked: boolean;
  review_feedback: string | null;
  reviewed_at: string | null;
  created_at: string;
  submitter: PersonLite | null;
  reviewer: PersonLite | null;
}

export interface Comment {
  id: string;
  task_id: string;
  parent_id: string | null;
  body: string;
  is_internal: boolean;
  kind: 'comment' | 'feedback' | 'clarification' | 'revision_request' | 'system';
  created_at: string;
  edited_at: string | null;
  author: PersonLite | null;
}

export interface Notification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
  task_id: string | null;
}

export interface ActivityEntry {
  id: number;
  task_id: string | null;
  action: string;
  from_status: TaskStatus | null;
  to_status: TaskStatus | null;
  details: Record<string, unknown>;
  created_at: string;
  actor: PersonLite | null;
}

export interface PerformanceRow {
  profile_id: string;
  full_name: string;
  job_title: string | null;
  role_id: string;
  avatar_url: string | null;
  total_assigned: number;
  completed: number;
  pending: number;
  overdue: number;
  in_revision: number;
  revision_rounds: number;
  avg_completion_hours: number | null;
  on_time_pct: number | null;
  weighted_output: number;
  open_hours: number;
  capacity_hours: number;
}

export interface TaskStats {
  total: number; drafts: number; new_tasks: number; in_progress: number; pending_review: number;
  revision_required: number; completed: number; overdue: number; due_today: number; assigned_today: number;
}

export type ActionResult<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; error: string };
