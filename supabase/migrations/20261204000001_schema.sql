-- =====================================================================
-- NthLift Workspace — core schema
-- Tables, enums, constraints, indexes. Business logic lives in 0002,
-- security (RLS) in 0003, storage in 0004, reference data in 0005.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
create type public.task_status as enum (
  'draft', 'assigned', 'acknowledged', 'in_progress', 'internal_review',
  'revision_required', 'resubmitted', 'approved', 'completed'
);

create type public.task_priority as enum ('low', 'normal', 'high', 'urgent');

create type public.attachment_section as enum ('reference', 'working', 'final', 'revision');

create type public.attachment_kind as enum ('file', 'link');

create type public.submission_status as enum ('pending', 'approved', 'revision_requested', 'superseded');

-- ---------------------------------------------------------------------
-- Company settings (singleton row id = 1)
-- ---------------------------------------------------------------------
create table public.company_settings (
  id smallint primary key default 1 check (id = 1),
  company_name text not null default 'NthLift',
  logo_url text,
  primary_color text not null default '#0B1F4B',
  accent_color text not null default '#2563EB',
  timezone text not null default 'Asia/Dubai',
  auto_complete_on_approval boolean not null default true,
  email_notifications_enabled boolean not null default false,
  default_weekly_capacity_hours numeric(6,2) not null default 40,
  status_labels jsonb not null default '{}'::jsonb,
  priority_labels jsonb not null default '{}'::jsonb,
  max_upload_mb integer not null default 500,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- ---------------------------------------------------------------------
-- Roles & permissions (customisable by super admin)
-- ---------------------------------------------------------------------
create table public.roles (
  id text primary key,                       -- 'super_admin', 'admin', 'team_lead', 'employee', or custom
  name text not null,
  description text,
  rank smallint not null default 10,         -- lower = more senior (used for ordering only)
  is_system boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.permissions (
  key text primary key,                      -- e.g. 'tasks.assign'
  label text not null,
  description text,
  category text not null default 'general'
);

create table public.role_permissions (
  role_id text not null references public.roles(id) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  primary key (role_id, permission_key)
);

-- ---------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  avatar_url text,
  phone text,
  job_title text,
  role_id text not null default 'employee' references public.roles(id),
  is_active boolean not null default true,
  weekly_capacity_hours numeric(6,2),
  notification_prefs jsonb not null default
    '{"in_app": true, "email": false, "types": {}}'::jsonb,
  is_demo boolean not null default false,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_email_key on public.profiles (lower(email));
create index profiles_role_idx on public.profiles (role_id);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  lead_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (team_id, profile_id)
);
create index team_members_profile_idx on public.team_members (profile_id);

-- ---------------------------------------------------------------------
-- Clients & projects
-- ---------------------------------------------------------------------
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  logo_url text,
  contact_person text,
  email text,
  phone text,
  website text,
  description text,
  account_manager_id uuid references public.profiles(id) on delete set null,
  brand_guidelines text,
  brand_guidelines_url text,
  reference_folder_url text,
  notes text,
  is_active boolean not null default true,
  is_demo boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index clients_name_key on public.clients (lower(name));
create index clients_active_idx on public.clients (is_active, name);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  name text not null,
  description text,
  status text not null default 'active' check (status in ('active', 'on_hold', 'completed', 'archived')),
  start_date date,
  end_date date,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index projects_client_idx on public.projects (client_id);

-- ---------------------------------------------------------------------
-- Task categories & templates
-- field_schema: [{ "key": "video_format", "label": "Video format",
--                  "type": "text|textarea|number|select|url|date", "options": [...] }]
-- ---------------------------------------------------------------------
create table public.task_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  icon text not null default 'square',
  color text not null default '#64748B',
  field_schema jsonb not null default '[]'::jsonb check (jsonb_typeof(field_schema) = 'array'),
  estimated_hours numeric(6,2) not null default 2 check (estimated_hours >= 0),
  complexity_weight numeric(5,2) not null default 1 check (complexity_weight > 0),
  sort_order integer not null default 100,
  is_active boolean not null default true,
  is_system boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.task_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category_id uuid not null references public.task_categories(id) on delete cascade,
  client_id uuid references public.clients(id) on delete set null,
  title text not null,
  priority public.task_priority not null default 'normal',
  instructions text,
  custom_fields jsonb not null default '{}'::jsonb,
  default_due_days integer check (default_due_days is null or default_due_days >= 0),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------
create sequence public.task_number_seq start 1001;

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  task_number integer not null unique default nextval('public.task_number_seq'),
  title text not null check (length(trim(title)) > 0),
  client_id uuid references public.clients(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  category_id uuid not null references public.task_categories(id),
  status public.task_status not null default 'assigned',
  priority public.task_priority not null default 'normal',
  deadline timestamptz,
  instructions text,
  description text,
  notes text,
  custom_fields jsonb not null default '{}'::jsonb,
  estimated_hours numeric(6,2) check (estimated_hours is null or estimated_hours >= 0),
  revision_count integer not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  assigned_by uuid references public.profiles(id) on delete set null,
  template_id uuid references public.task_templates(id) on delete set null,
  duplicated_from uuid references public.tasks(id) on delete set null,
  assigned_at timestamptz,
  acknowledged_at timestamptz,
  started_at timestamptz,
  submitted_at timestamptz,
  approved_at timestamptz,
  completed_at timestamptz,
  overdue_notified_at timestamptz,
  reminder_sent_at timestamptz,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A task that is not a draft must have a deadline
  constraint tasks_deadline_required check (status = 'draft' or deadline is not null)
);
create index tasks_status_idx on public.tasks (status);
create index tasks_deadline_idx on public.tasks (deadline);
create index tasks_client_idx on public.tasks (client_id, created_at desc);
create index tasks_category_idx on public.tasks (category_id);
create index tasks_created_by_idx on public.tasks (created_by);
create index tasks_created_at_idx on public.tasks (created_at desc);
create index tasks_open_deadline_idx on public.tasks (deadline)
  where status not in ('draft', 'approved', 'completed');
create index tasks_title_search_idx on public.tasks using gin (to_tsvector('simple', title));

create table public.task_assignees (
  task_id uuid not null references public.tasks(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  is_primary boolean not null default false,
  assigned_by uuid references public.profiles(id) on delete set null,
  assigned_at timestamptz not null default now(),
  primary key (task_id, profile_id)
);
-- exactly one primary owner per task (enforced as "at most one" here; create_task guarantees one)
create unique index task_assignees_one_primary on public.task_assignees (task_id) where is_primary;
create index task_assignees_profile_idx on public.task_assignees (profile_id);

-- ---------------------------------------------------------------------
-- Submissions, revisions, attachments, comments
-- ---------------------------------------------------------------------
create table public.task_submissions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  submitted_by uuid references public.profiles(id) on delete set null,
  version_number integer not null,            -- 1, 2, 3 ...
  label text not null,                        -- 'Version 1', 'Revision 1', ...
  notes text,
  status public.submission_status not null default 'pending',
  is_locked boolean not null default false,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_feedback text,
  created_at timestamptz not null default now(),
  unique (task_id, version_number)
);
create index task_submissions_task_idx on public.task_submissions (task_id, version_number desc);
create index task_submissions_pending_idx on public.task_submissions (created_at desc) where status = 'pending';

create table public.task_revisions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  submission_id uuid references public.task_submissions(id) on delete set null,
  round_number integer not null,
  requested_by uuid references public.profiles(id) on delete set null,
  feedback text not null check (length(trim(feedback)) > 0),
  resolved_submission_id uuid references public.task_submissions(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (task_id, round_number)
);

create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  parent_id uuid references public.task_comments(id) on delete cascade,
  body text not null check (length(trim(body)) > 0),
  is_internal boolean not null default false,          -- manager-only note
  kind text not null default 'comment'
    check (kind in ('comment', 'feedback', 'clarification', 'revision_request', 'system')),
  mentions uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index task_comments_task_idx on public.task_comments (task_id, created_at);

create table public.task_attachments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  uploaded_by uuid references public.profiles(id) on delete set null,
  section public.attachment_section not null default 'reference',
  kind public.attachment_kind not null,
  file_name text not null,
  storage_path text,
  external_url text,
  mime_type text,
  size_bytes bigint,
  submission_id uuid references public.task_submissions(id) on delete set null,
  comment_id uuid references public.task_comments(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint attachment_target check (
    (kind = 'file' and storage_path is not null) or
    (kind = 'link' and external_url is not null and external_url ~* '^https?://')
  )
);
create index task_attachments_task_idx on public.task_attachments (task_id, created_at);
create index task_attachments_submission_idx on public.task_attachments (submission_id);

-- ---------------------------------------------------------------------
-- Notifications & activity
-- ---------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  task_id uuid references public.tasks(id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  link text,
  read_at timestamptz,
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_recipient_idx on public.notifications (recipient_id, created_at desc);
create index notifications_unread_idx on public.notifications (recipient_id) where read_at is null;
create index notifications_email_queue_idx on public.notifications (created_at) where emailed_at is null;

create table public.activity_logs (
  id bigserial primary key,
  task_id uuid references public.tasks(id) on delete cascade,
  client_id uuid references public.clients(id) on delete set null,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  from_status public.task_status,
  to_status public.task_status,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index activity_logs_task_idx on public.activity_logs (task_id, created_at desc);
create index activity_logs_created_idx on public.activity_logs (created_at desc);
create index activity_logs_actor_idx on public.activity_logs (actor_id, created_at desc);

-- ---------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger trg_profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger trg_clients_touch before update on public.clients for each row execute function public.touch_updated_at();
create trigger trg_projects_touch before update on public.projects for each row execute function public.touch_updated_at();
create trigger trg_categories_touch before update on public.task_categories for each row execute function public.touch_updated_at();
create trigger trg_templates_touch before update on public.task_templates for each row execute function public.touch_updated_at();
create trigger trg_tasks_touch before update on public.tasks for each row execute function public.touch_updated_at();
create trigger trg_settings_touch before update on public.company_settings for each row execute function public.touch_updated_at();
