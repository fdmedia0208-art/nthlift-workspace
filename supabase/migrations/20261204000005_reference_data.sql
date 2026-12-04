-- =====================================================================
-- NthLift Workspace — reference data (roles, permissions, categories,
-- templates, settings). Safe to re-run.
-- =====================================================================

insert into public.company_settings (id, max_upload_mb) values (1, 50) on conflict (id) do nothing;

insert into public.roles (id, name, description, rank, is_system) values
  ('super_admin', 'Super Admin', 'Full access to everything, including permissions and settings', 0, true),
  ('admin', 'Admin / Project Manager', 'Creates clients and tasks, assigns work, reviews and approves', 1, true),
  ('team_lead', 'Team Lead', 'Distributes work within their team and reviews submissions', 2, true),
  ('employee', 'Employee', 'Works on assigned tasks and submits work for review', 3, true)
on conflict (id) do nothing;

insert into public.permissions (key, label, description, category) values
  ('users.manage', 'Manage users', 'Create, deactivate and delete users; change roles; manage teams', 'Administration'),
  ('permissions.manage', 'Manage permissions', 'Edit what each role can do', 'Administration'),
  ('settings.manage', 'Manage company settings', 'Company profile, branding, timezone, workflow labels, integrations', 'Administration'),
  ('activity.view', 'View activity logs', 'See the full audit log', 'Administration'),
  ('categories.manage', 'Manage task categories', 'Create and edit categories and their fields', 'Configuration'),
  ('templates.manage', 'Manage task templates', 'Create, edit and delete templates', 'Configuration'),
  ('clients.manage', 'Manage clients', 'Create and edit clients and projects', 'Clients'),
  ('tasks.create', 'Create tasks', 'Create tasks and drafts', 'Tasks'),
  ('tasks.assign', 'Assign tasks', 'Assign tasks to employees', 'Tasks'),
  ('tasks.reassign', 'Reassign any task', 'Move any task to other employees', 'Tasks'),
  ('tasks.edit_any', 'Edit any task', 'Edit details, deadlines and priorities of any task', 'Tasks'),
  ('tasks.delete', 'Delete tasks', 'Permanently delete tasks', 'Tasks'),
  ('tasks.view_all', 'View all tasks', 'See every task in the company', 'Tasks'),
  ('tasks.view_team', 'View team tasks', 'See tasks of people in teams they lead', 'Tasks'),
  ('reviews.approve', 'Review & approve work', 'Approve submissions, request revisions, add feedback', 'Review'),
  ('reports.view', 'View reports', 'Access reports and exports', 'Reports'),
  ('team.view_workload', 'View team workload', 'See performance and workload of team members', 'Reports')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_key)
select 'admin', k from unnest(array[
  'clients.manage', 'tasks.create', 'tasks.assign', 'tasks.reassign', 'tasks.edit_any', 'tasks.delete',
  'tasks.view_all', 'reviews.approve', 'reports.view', 'team.view_workload', 'templates.manage', 'activity.view'
]) k
on conflict do nothing;

insert into public.role_permissions (role_id, permission_key)
select 'team_lead', k from unnest(array[
  'tasks.create', 'tasks.assign', 'tasks.view_team', 'reviews.approve', 'team.view_workload'
]) k
on conflict do nothing;
-- employees rely on the built-in baseline: see own tasks, update status, submit, comment.

-- ---------------------------------------------------------------------
-- Categories with their custom fields
-- (client, assignee, deadline, priority are core task fields)
-- ---------------------------------------------------------------------
insert into public.task_categories (name, slug, icon, color, estimated_hours, complexity_weight, sort_order, is_system, field_schema) values
('Video Editing', 'video-editing', 'clapperboard', '#2563EB', 4, 2, 10, true, '[
  {"key":"video_format","label":"Video format","type":"select","options":["Instagram Reel","YouTube Short","YouTube Long Form","Promotional Video","Podcast Editing","Advertisement","Personal Branding Video","Other"]},
  {"key":"aspect_ratio","label":"Aspect ratio","type":"select","options":["9:16","16:9","1:1","4:5"]},
  {"key":"duration","label":"Video duration","type":"text","placeholder":"e.g. 45s, 8 min"},
  {"key":"editing_style","label":"Editing style","type":"text","placeholder":"e.g. fast cuts, captions, b-roll"},
  {"key":"footage_link","label":"Footage / reference link","type":"url"},
  {"key":"script_reference","label":"Script / reference","type":"textarea"}
]'),
('Carousel Design', 'carousel-design', 'gallery-horizontal', '#7C3AED', 3, 1.5, 20, true, '[
  {"key":"slides","label":"Number of slides","type":"number"},
  {"key":"dimensions","label":"Dimensions","type":"select","options":["1080×1350 (4:5)","1080×1080 (1:1)","1080×1920 (9:16)","Other"]},
  {"key":"reference_design","label":"Reference design","type":"url"},
  {"key":"brand_guidelines","label":"Brand guidelines","type":"url"},
  {"key":"copy","label":"Content / copy","type":"textarea"}
]'),
('Static Graphic', 'static-graphic', 'image', '#0891B2', 1.5, 1, 30, true, '[
  {"key":"graphic_type","label":"Graphic type","type":"select","options":["Promotional Poster","Birthday Creative","Announcement","Event Poster","Real Estate Creative","Social Media Post","Advertisement"]},
  {"key":"dimensions","label":"Dimensions","type":"text","placeholder":"e.g. 1080×1350"},
  {"key":"reference_image","label":"Reference image","type":"url"},
  {"key":"required_text","label":"Required text","type":"textarea"},
  {"key":"brand_colors","label":"Brand colors","type":"text","placeholder":"#0B1F4B, #FFFFFF"}
]'),
('Script Writing', 'script-writing', 'file-text', '#059669', 2, 1, 40, true, '[
  {"key":"language","label":"Content language","type":"select","options":["English","Tamil","Tanglish","Hindi","Malayalam","Other"]},
  {"key":"platform","label":"Platform","type":"select","options":["Instagram","YouTube","LinkedIn","Facebook","TikTok","Other"]},
  {"key":"content_category","label":"Content category","type":"text"},
  {"key":"target_audience","label":"Target audience","type":"text"},
  {"key":"duration","label":"Duration","type":"text","placeholder":"e.g. 60s"},
  {"key":"reference","label":"Reference","type":"url"}
]'),
('Creative Direction', 'creative-direction', 'megaphone', '#DC2626', 6, 3, 50, true, '[
  {"key":"shoot_date","label":"Shoot date","type":"date"},
  {"key":"shoot_location","label":"Shoot location","type":"text"},
  {"key":"concept","label":"Concept","type":"textarea"},
  {"key":"reference_video","label":"Reference video","type":"url"},
  {"key":"camera_instructions","label":"Camera instructions","type":"textarea"},
  {"key":"shot_list","label":"Shot list","type":"textarea"},
  {"key":"props","label":"Props or requirements","type":"textarea"},
  {"key":"assigned_team","label":"Assigned team (crew)","type":"text"}
]'),
('Video Shoot', 'video-shoot', 'video', '#EA580C', 5, 2.5, 60, true, '[
  {"key":"shoot_date","label":"Shoot date","type":"date"},
  {"key":"shoot_location","label":"Location","type":"text"},
  {"key":"shot_list","label":"Shot list","type":"textarea"}
]'),
('Thumbnail Design', 'thumbnail-design', 'panels-top-left', '#DB2777', 1, 0.75, 70, true, '[
  {"key":"video_link","label":"Video link","type":"url"},
  {"key":"headline","label":"Headline text","type":"text"}
]'),
('Social Media Post', 'social-media-post', 'share-2', '#4F46E5', 1, 0.75, 80, true, '[
  {"key":"platform","label":"Platform","type":"select","options":["Instagram","Facebook","LinkedIn","YouTube","X","Other"]},
  {"key":"publish_at","label":"Publish date","type":"date"},
  {"key":"caption","label":"Caption","type":"textarea"}
]'),
('Other', 'other', 'shapes', '#64748B', 2, 1, 999, true, '[]')
on conflict (slug) do nothing;

-- ---------------------------------------------------------------------
-- Starter templates
-- ---------------------------------------------------------------------
insert into public.task_templates (name, category_id, title, priority, custom_fields, default_due_days)
select v.name, c.id, v.title, 'normal', v.fields::jsonb, v.days
from (values
  ('Instagram Reel Editing', 'video-editing', 'Instagram Reel Editing', '{"video_format":"Instagram Reel","aspect_ratio":"9:16"}', 1),
  ('Instagram Carousel', 'carousel-design', 'Instagram Carousel', '{"dimensions":"1080×1350 (4:5)"}', 1),
  ('Promotional Static Creative', 'static-graphic', 'Promotional Static Creative', '{"graphic_type":"Promotional Poster"}', 1),
  ('Instagram Reel Script', 'script-writing', 'Instagram Reel Script', '{"platform":"Instagram","language":"English"}', 1),
  ('Personal Branding Shoot Direction', 'creative-direction', 'Personal Branding Shoot Direction', '{}', 3)
) as v(name, slug, title, fields, days)
join public.task_categories c on c.slug = v.slug
where not exists (select 1 from public.task_templates t where t.name = v.name);
