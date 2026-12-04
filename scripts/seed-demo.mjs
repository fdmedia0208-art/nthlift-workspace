// Creates clearly-flagged demo data for initial testing.
//   node --env-file=.env.local scripts/seed-demo.mjs
// Remove it later from Settings → Company → "Remove all demo data", or: node --env-file=.env.local scripts/remove-demo.mjs
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }
const db = createClient(url, key, { auth: { persistSession: false } });
const PASSWORD = process.env.DEMO_PASSWORD || 'NthLift-Demo-2026';

const { count: profileCount } = await db.from('profiles').select('id', { count: 'exact', head: true });
if (!profileCount) {
  console.error('Create your own super admin account first (the first account becomes super admin), then run this script.');
  process.exit(1);
}

const people = [
  { email: 'demo.manager@nthlift.com', full_name: 'Maya Menon', role: 'admin', job_title: 'Project Manager' },
  { email: 'demo.lead@nthlift.com', full_name: 'Kiran Rao', role: 'team_lead', job_title: 'Design Lead' },
  { email: 'demo.editor@nthlift.com', full_name: 'Ravi Kumar', role: 'employee', job_title: 'Video Editor' },
  { email: 'demo.editor2@nthlift.com', full_name: 'Arun Das', role: 'employee', job_title: 'Video Editor' },
  { email: 'demo.designer@nthlift.com', full_name: 'Anu Thomas', role: 'employee', job_title: 'Graphic Designer' },
  { email: 'demo.writer@nthlift.com', full_name: 'Divya Iyer', role: 'employee', job_title: 'Script Writer' },
];
const ids = {};
for (const p of people) {
  const { data, error } = await db.auth.admin.createUser({
    email: p.email, password: PASSWORD, email_confirm: true,
    user_metadata: { full_name: p.full_name, job_title: p.job_title }, app_metadata: { role: p.role, is_demo: true },
  });
  if (error && !/already/i.test(error.message)) throw error;
  const id = data?.user?.id ?? (await db.from('profiles').select('id').eq('email', p.email).single()).data.id;
  await db.from('profiles').update({ role_id: p.role, is_demo: true, job_title: p.job_title }).eq('id', id);
  ids[p.email.split('@')[0].replace('demo.', '')] = id;
}

const { data: team } = await db.from('teams').upsert({ name: 'Design (demo)', lead_id: ids.lead }, { onConflict: 'name' }).select('id').single();
await db.from('team_members').upsert([{ team_id: team.id, profile_id: ids.designer }], { onConflict: 'team_id,profile_id' });

const clientRows = [
  { name: 'Acme Realty (demo)', contact_person: 'Sara Al Mansoori', email: 'sara@example.com', website: 'https://example.com', account_manager_id: ids.manager, brand_guidelines: 'Navy + gold. Montserrat headings. Calm, premium tone.' },
  { name: 'Spice Route Kitchen (demo)', contact_person: 'Vikram', email: 'vikram@example.com', account_manager_id: ids.manager },
  { name: 'Dr. Lina Clinic (demo)', contact_person: 'Dr. Lina', email: 'lina@example.com', account_manager_id: ids.manager },
];
const clients = [];
for (const c of clientRows) {
  const { data, error } = await db.from('clients').upsert({ ...c, is_demo: true, created_by: ids.manager }, { onConflict: 'name' }).select('id').single();
  if (error) { const { data: ex } = await db.from('clients').select('id').eq('name', c.name).single(); clients.push(ex.id); } else clients.push(data.id);
}

const { data: cats } = await db.from('task_categories').select('id, slug');
const cat = Object.fromEntries(cats.map((c) => [c.slug, c.id]));
const h = (hours) => new Date(Date.now() + hours * 3600e3).toISOString();
const tasks = [
  ['Instagram Reel — Marina Heights launch', 'video-editing', 0, 'editor', h(6), 'high', 'in_progress', { video_format: 'Instagram Reel', aspect_ratio: '9:16', duration: '30s' }],
  ['Podcast Ep. 14 cleanup + chapters', 'video-editing', 2, 'editor2', h(48), 'normal', 'assigned', { video_format: 'Podcast Editing', aspect_ratio: '16:9' }],
  ['5 tips carousel — healthy breakfast', 'carousel-design', 1, 'designer', h(28), 'normal', 'acknowledged', { slides: 6, dimensions: '1080×1350 (4:5)' }],
  ['Diwali offer poster', 'static-graphic', 1, 'designer', h(-5), 'urgent', 'in_progress', { graphic_type: 'Promotional Poster' }],
  ['Reel script — skincare myths (Tanglish)', 'script-writing', 2, 'writer', h(20), 'normal', 'assigned', { language: 'Tanglish', platform: 'Instagram', duration: '45s' }],
  ['Founder personal branding shoot', 'creative-direction', 0, 'lead', h(96), 'high', 'assigned', { shoot_location: 'Dubai Marina', concept: 'Day in the life' }],
  ['YouTube thumbnail — market update', 'thumbnail-design', 0, 'designer', h(-30), 'normal', 'completed', {}],
];
let n = 0;
for (const [title, slug, ci, who, deadline, priority, status, fields] of tasks) {
  const { data: t, error } = await db.from('tasks').insert({
    title, category_id: cat[slug], client_id: clients[ci], deadline, priority, status, custom_fields: fields,
    instructions: 'Demo task — created by scripts/seed-demo.mjs', created_by: ids.manager, assigned_by: ids.manager, is_demo: true,
  }).select('id').single();
  if (error) { console.error(title, error.message); continue; }
  await db.from('task_assignees').insert({ task_id: t.id, profile_id: ids[who], is_primary: true, assigned_by: ids.manager });
  n++;
}
console.log(`Demo data ready: ${people.length} users (password: ${PASSWORD}), ${clients.length} clients, ${n} tasks.`);
