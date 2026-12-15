// NthLift database scenario tests.
// Runs the migrations' workflow + security logic as real users through Postgres RLS
// (role `authenticated` + JWT claims), exactly as Supabase's API would.
//
//   DATABASE_URL=postgres://postgres@localhost:54322/nthlift_test node tests/db/run.mjs
import pg from 'pg';

const url = process.env.DATABASE_URL || 'postgres://postgres@/nthlift_test?host=/tmp&port=54322';
const db = new pg.Client({ connectionString: url });
await db.connect();

let passed = 0, failed = 0;
const results = [];
function ok(cond, msg) {
  if (cond) { passed++; results.push(`  ✓ ${msg}`); }
  else { failed++; results.push(`  ✗ ${msg}`); }
}
function section(name) { results.push(`\n${name}`); }

async function as(userId, sql, params = []) {
  await db.query('begin');
  try {
    await db.query('set local role authenticated');
    await db.query(`select set_config('request.jwt.claims', $1, true)`,
      [JSON.stringify({ sub: userId, role: 'authenticated' })]);
    const r = await db.query(sql, params);
    await db.query('commit');
    return r;
  } catch (e) {
    await db.query('rollback');
    throw e;
  }
}
async function fails(userId, sql, params = []) {
  try { await as(userId, sql, params); return null; } catch (e) { return e.message; }
}
async function sys(sql, params = []) { return db.query(sql, params); }
async function sysFails(sql, params = []) { try { await db.query('savepoint sf'); await db.query(sql, params); await db.query('release savepoint sf'); return null; } catch (e) { await db.query('rollback to savepoint sf').catch(() => {}); return e.message; } }

async function createUser(email, name, role) {
  const r = await sys(
    `insert into auth.users (email, raw_user_meta_data, raw_app_meta_data)
     values ($1, jsonb_build_object('full_name', $2::text), jsonb_build_object('role', $3::text)) returning id`,
    [email, name, role]);
  return r.rows[0].id;
}
const notifs = async (uid, type) =>
  (await as(uid, `select * from notifications where ($1::text is null or type = $1) order by created_at`, [type ?? null])).rows;

// ------------------------------------------------------------------ setup
await sys(`truncate auth.users cascade`);
await sys(`truncate public.clients, public.tasks, public.teams, public.activity_logs cascade`);
// truncating profiles cascades to chat; recreate the main channel as the migration does
await sys(`insert into chat_channels (kind, name, description, is_default) select 'channel', 'general', 'Everyone', true where not exists (select 1 from chat_channels where is_default)`);

const owner = await createUser('owner@nthlift.com', 'Arjun Owner', 'employee'); // first user -> super_admin
const manager = await createUser('maya@nthlift.com', 'Maya Manager', 'admin');
const editor = await createUser('ravi@nthlift.com', 'Ravi Editor', 'employee');
const designer = await createUser('anu@nthlift.com', 'Anu Designer', 'employee');
const lead = await createUser('kiran@nthlift.com', 'Kiran Lead', 'team_lead');
// A self-signup can only set user_metadata; roles are only read from app_metadata (service role)
const sneaky = (await sys(`insert into auth.users (email, raw_user_meta_data) values ('sneaky@x.com', '{"full_name":"Sneaky","role":"super_admin"}') returning id`)).rows[0].id;

section('Setup');
const roles = Object.fromEntries((await sys(`select id, role_id from profiles`)).rows.map(r => [r.id, r.role_id]));
ok(roles[owner] === 'super_admin', 'first user becomes super admin automatically');
ok(roles[manager] === 'admin' && roles[editor] === 'employee' && roles[lead] === 'team_lead', 'roles from app_metadata applied');
const team = (await as(owner, `insert into teams (name, lead_id) values ('Design', $1) returning id`, [lead])).rows[0].id;
await as(owner, `insert into team_members (team_id, profile_id) values ($1, $2)`, [team, designer]);
ok(true, 'super admin created a team led by Kiran with Anu as member');

const cat = Object.fromEntries((await sys(`select slug, id from task_categories`)).rows.map(r => [r.slug, r.id]));
ok(Object.keys(cat).length >= 9, 'default task categories seeded');

// ------------------------------------------------------------------ Scenario 1
section('Scenario 1 — Admin creates a client and assigns a video editing task');
ok(!!(await fails(editor, `insert into clients (name) values ('Hacker Co')`)), 'employee cannot create clients');
const client = (await as(manager,
  `insert into clients (name, contact_person, email, account_manager_id) values ('Acme Realty', 'Sara', 'sara@acme.ae', $1) returning id`,
  [manager])).rows[0].id;
ok(!!client, 'manager created client Acme Realty');

const deadline = new Date(Date.now() + 2 * 86400e3).toISOString();
const task1 = (await as(manager, `select create_task($1::jsonb) as id`, [JSON.stringify({
  title: 'Instagram Reel — Marina launch', category_id: cat['video-editing'], client_id: client,
  primary_assignee_id: editor, assignee_ids: [editor], deadline, priority: 'high',
  custom_fields: { video_format: 'Instagram Reel', aspect_ratio: '9:16' },
  reference_links: [{ url: 'https://drive.google.com/drive/folders/abc', name: 'Raw footage' }],
})])).rows[0].id;
ok(!!task1, 'create_task returned a task id (only required fields + optional extras)');
const t1 = (await sys(`select * from tasks where id = $1`, [task1])).rows[0];
ok(t1.status === 'assigned' && t1.assigned_at && t1.task_number >= 1001, `task is "assigned" with number #${t1.task_number}`);
ok((await sys(`select count(*)::int c from task_assignees where task_id = $1 and is_primary`, [task1])).rows[0].c === 1, 'primary owner recorded');
ok((await sys(`select count(*)::int c from task_attachments where task_id = $1 and section = 'reference'`, [task1])).rows[0].c === 1, 'reference link stored');
ok(!!(await fails(manager, `select create_task($1::jsonb)`, [JSON.stringify({ title: 'No deadline', category_id: cat['static-graphic'], assignee_ids: [editor] })])),
  'assigning without a deadline is rejected');
ok(!!(await fails(editor, `select create_task($1::jsonb)`, [JSON.stringify({ title: 'x', category_id: cat['other'], assignee_ids: [editor], deadline })])),
  'employee cannot create tasks');

// ------------------------------------------------------------------ Scenario 2
section('Scenario 2 — Editor logs in and sees the new task');
const seen = (await as(editor, `select id, title from tasks`)).rows;
ok(seen.length === 1 && seen[0].id === task1, 'editor sees exactly the assigned task');
const n2 = await notifs(editor, 'task.assigned');
ok(n2.length === 1 && n2[0].link === `/tasks/${task1}`, 'editor received "New task assigned" notification with link');
ok((await as(editor, `select count(*)::int c from clients`)).rows[0].c === 1, 'editor can see the client of their task');

// ------------------------------------------------------------------ Scenario 3
section('Scenario 3 — Editor acknowledges, starts work, updates status');
ok(!!(await fails(editor, `update tasks set status = 'completed' where id = $1`, [task1])), 'direct status update is blocked (must use workflow)');
ok(!!(await fails(editor, `select change_task_status($1, 'approved')`, [task1])), 'editor cannot approve their own work');
await as(editor, `select change_task_status($1, 'acknowledged')`, [task1]);
await as(editor, `select change_task_status($1, 'in_progress')`, [task1]);
const t3 = (await sys(`select status, acknowledged_at, started_at from tasks where id = $1`, [task1])).rows[0];
ok(t3.status === 'in_progress' && t3.acknowledged_at && t3.started_at, 'status in_progress with acknowledged/started timestamps');
ok(!!(await fails(editor, `select change_task_status($1, 'internal_review')`, [task1])), 'cannot jump to review without submitting work');
const dl = await as(editor, `update tasks set deadline = now() + interval '30 days' where id = $1`, [task1]).catch(e => ({ rowCount: 0, e }));
ok(dl.rowCount === 0 && (await sys(`select deadline from tasks where id = $1`, [task1])).rows[0].deadline.toISOString() === new Date(deadline).toISOString(),
  'employee cannot change the deadline');

// ------------------------------------------------------------------ Scenario 4
section('Scenario 4 — Editor uploads the final video');
const path1 = `${task1}/final/v1-marina-reel.mp4`;
await as(editor, `insert into storage.objects (bucket_id, name, owner) values ('task-files', $1, $2)`, [path1, editor]);
ok(!!(await fails(designer, `insert into storage.objects (bucket_id, name, owner) values ('task-files', $1, $2)`, [`${task1}/final/evil.mp4`, designer])),
  'unrelated employee cannot upload into this task\'s storage folder');
ok(!!(await fails(editor, `select submit_work($1, 'x', '[]'::jsonb)`, [task1])), 'submission requires at least one file or link');
const sub1 = (await as(editor, `select submit_work($1, $2, $3::jsonb) as id`, [task1, 'First cut ready', JSON.stringify([
  { kind: 'file', file_name: 'marina-reel-v1.mp4', storage_path: path1, mime_type: 'video/mp4', size_bytes: 48_000_000 },
  { kind: 'link', external_url: 'https://www.dropbox.com/s/xyz/marina-4k.mov', file_name: '4K master (Dropbox)' },
])])).rows[0].id;
const s1 = (await sys(`select * from task_submissions where id = $1`, [sub1])).rows[0];
ok(s1.label === 'Version 1' && s1.status === 'pending', 'submission saved as "Version 1"');
ok((await sys(`select status from tasks where id = $1`, [task1])).rows[0].status === 'internal_review', 'task moved to Internal Review');

// ------------------------------------------------------------------ Scenario 5
section('Scenario 5 — Manager is notified and reviews the submission');
const n5 = await notifs(manager, 'work.submitted');
ok(n5.length === 1, 'manager received "Work submitted for review"');
const queue = (await as(manager, `select s.id from task_submissions s where s.status = 'pending'`)).rows;
ok(queue.length === 1 && queue[0].id === sub1, 'submission appears in the review queue');
ok((await as(manager, `select count(*)::int c from task_attachments where submission_id = $1`, [sub1])).rows[0].c === 2, 'manager sees both submitted items');

// ------------------------------------------------------------------ Scenario 6
section('Scenario 6 — Manager requests a revision');
ok(!!(await fails(manager, `select review_submission($1, 'revision', '  ')`, [sub1])), 'revision without feedback is rejected');
await as(manager, `select review_submission($1, 'revision', $2)`, [sub1, 'Improve the opening hook and change background music.']);
const t6 = (await sys(`select status, revision_count from tasks where id = $1`, [task1])).rows[0];
ok(t6.status === 'revision_required' && t6.revision_count === 1, 'task is Revision Required, round 1');
ok((await sys(`select status from task_submissions where id = $1`, [sub1])).rows[0].status === 'revision_requested', 'previous submission preserved (marked revision_requested)');
ok((await notifs(editor, 'revision.requested')).length === 1, 'editor notified of revision request');
ok((await as(editor, `select count(*)::int c from task_comments where kind = 'revision_request'`)).rows[0].c === 1, 'feedback visible in task comments');

// ------------------------------------------------------------------ Scenario 7
section('Scenario 7 — Editor uploads the revised version');
await as(editor, `select change_task_status($1, 'in_progress')`, [task1]);
const path2 = `${task1}/revision/r1-marina-reel.mp4`;
await as(editor, `insert into storage.objects (bucket_id, name, owner) values ('task-files', $1, $2)`, [path2, editor]);
const sub2 = (await as(editor, `select submit_work($1, 'New hook + music', $2::jsonb) as id`, [task1, JSON.stringify([
  { kind: 'file', file_name: 'marina-reel-r1.mp4', storage_path: path2, mime_type: 'video/mp4', size_bytes: 51_000_000 }])])).rows[0].id;
const s2 = (await sys(`select label, version_number from task_submissions where id = $1`, [sub2])).rows[0];
ok(s2.label === 'Revision 1' && s2.version_number === 2, 'second submission labelled "Revision 1"');
ok((await sys(`select status from tasks where id = $1`, [task1])).rows[0].status === 'resubmitted', 'task is Resubmitted');
ok((await sys(`select count(*)::int c from task_revisions where task_id = $1 and resolved_submission_id = $2`, [task1, sub2])).rows[0].c === 1, 'revision round linked to the resubmission');
ok((await sys(`select count(*)::int c from task_submissions where task_id = $1`, [task1])).rows[0].c === 2, 'both versions kept in history');

// ------------------------------------------------------------------ Scenario 8
section('Scenario 8 — Manager approves');
await as(manager, `select review_submission($1, 'approve', 'Great work!')`, [sub2]);
const t8 = (await sys(`select status, approved_at, completed_at from tasks where id = $1`, [task1])).rows[0];
ok(t8.status === 'completed' && t8.approved_at && t8.completed_at, 'task approved and completed (auto-complete on approval)');
ok((await sys(`select is_locked, status from task_submissions where id = $1`, [sub2])).rows[0].is_locked, 'approved version is locked');
ok(!!(await fails(manager, `delete from task_attachments where submission_id = $1`, [sub2])), 'locked files cannot be deleted, even by a manager');
ok(!!(await fails(editor, `delete from storage.objects where name = $1`, [path2])) ||
   (await sys(`select count(*)::int c from storage.objects where name = $1`, [path2])).rows[0].c === 1, 'locked file stays in storage');
ok((await notifs(editor, 'task.approved')).length === 1, 'editor notified of approval');
ok(!!(await fails(manager, `select review_submission($1, 'approve')`, [sub2])), 'cannot review the same submission twice');

// ------------------------------------------------------------------ Scenario 9
section('Scenario 9 — Dashboard statistics');
const deadline2 = new Date(Date.now() + 5 * 3600e3).toISOString(); // later today-ish
const task2 = (await as(manager, `select create_task($1::jsonb) as id`, [JSON.stringify({
  title: 'Carousel — 5 tips', category_id: cat['carousel-design'], client_id: client, assignee_ids: [designer], deadline: deadline2 })])).rows[0].id;
const draft = (await as(manager, `select create_task($1::jsonb) as id`, [JSON.stringify({
  title: 'Draft script', category_id: cat['script-writing'], status: 'draft', assignee_ids: [editor] })])).rows[0].id;
ok((await notifs(editor, 'task.assigned')).length === 1, 'drafts do not notify assignees');
const st = (await as(manager, `select * from task_stats()`)).rows[0];
ok(Number(st.total) === 2 && Number(st.completed) === 1 && Number(st.new_tasks) === 1 && Number(st.drafts) === 1,
  `manager stats: total=${st.total} completed=${st.completed} new=${st.new_tasks} drafts=${st.drafts}`);
const mine = (await as(editor, `select * from task_stats(null, null, true)`)).rows[0];
ok(Number(mine.total) === 1 && Number(mine.completed) === 1, 'editor personal stats only count own tasks');
const perf = (await as(manager, `select * from employee_performance()`)).rows;
const ravi = perf.find(p => p.profile_id === editor);
ok(ravi && Number(ravi.completed) === 1 && Number(ravi.on_time_pct) === 100 && Number(ravi.revision_rounds) === 1,
  `performance from real records: completed=${ravi?.completed}, on-time=${ravi?.on_time_pct}%, revisions=${ravi?.revision_rounds}`);
ok(Number(ravi.weighted_output) === 2, 'complexity-weighted output uses category weight (video = 2)');
await as(manager, `select assign_draft($1)`, [draft]).catch(() => {});
ok((await sys(`select status from tasks where id = $1`, [draft])).rows[0].status === 'draft', 'draft without deadline cannot be assigned');
await as(manager, `update tasks set deadline = now() + interval '3 days' where id = $1`, [draft]);
await as(manager, `select assign_draft($1)`, [draft]);
ok((await notifs(editor, 'task.assigned')).length === 2, 'assigning the draft notifies the assignee');
const st2 = (await as(manager, `select * from task_stats()`)).rows[0];
ok(Number(st2.total) === 3 && Number(st2.drafts) === 0, 'stats update after the draft is assigned');
const rep = (await as(manager, `select report_data(now() - interval '1 day', now() + interval '1 day') r`)).rows[0].r;
ok(rep.completed === 1 && rep.assigned === 3 && rep.revisions === 1, `report_data: assigned=${rep.assigned} completed=${rep.completed} revisions=${rep.revisions}`);

// ------------------------------------------------------------------ Scenario 10
section('Scenario 10 — Another employee cannot access unauthorised information');
ok((await as(designer, `select count(*)::int c from tasks where id = $1`, [task1])).rows[0].c === 0, 'designer cannot see the editor\'s task');
ok((await as(designer, `select count(*)::int c from task_comments where task_id = $1`, [task1])).rows[0].c === 0, '…nor its comments');
ok((await as(designer, `select count(*)::int c from task_attachments where task_id = $1`, [task1])).rows[0].c === 0, '…nor its files');
ok((await as(designer, `select count(*)::int c from task_submissions where task_id = $1`, [task1])).rows[0].c === 0, '…nor its submissions');
ok((await as(designer, `select count(*)::int c from storage.objects where name like $1`, [`${task1}/%`])).rows[0].c === 0, '…nor download its stored files');
ok((await as(designer, `select count(*)::int c from activity_logs where task_id = $1`, [task1])).rows[0].c === 0, '…nor its activity timeline');
ok((await as(designer, `select count(*)::int c from notifications where recipient_id = $1`, [editor])).rows[0].c === 0, '…nor other people\'s notifications');
ok(!!(await fails(designer, `select change_task_status($1, 'in_progress')`, [task1])), '…nor change its status');
ok(!!(await fails(designer, `select submit_work($1, 'x', '[{"kind":"link","external_url":"https://x.com"}]')`, [task1])), '…nor submit to it');
const upd = await as(designer, `update tasks set title = 'hijack' where id = $1`, [task1]);
ok(upd.rowCount === 0, '…nor edit it');
const del = await as(editor, `delete from tasks where id = $1`, [task1]);
ok(del.rowCount === 0, 'employees cannot delete tasks (even their own)');
await as(editor, `update profiles set role_id = 'super_admin', full_name = 'Ravi K' where id = $1`, [editor]);
const rp = (await sys(`select role_id, full_name from profiles where id = $1`, [editor])).rows[0];
ok(rp.role_id === 'employee' && rp.full_name === 'Ravi K', 'employee can edit own name but not escalate own role');
ok(!!(await fails(manager, `insert into role_permissions values ('employee', 'tasks.view_all')`)), 'admin cannot edit role permissions (super admin only)');
ok((await sys(`select role_id from profiles where id = $1`, [sneaky])).rows[0].role_id === 'employee',
   'a role placed in user_metadata (self-signup) is ignored → employee');
// internal notes
await as(manager, `insert into task_comments (task_id, author_id, body, is_internal) values ($1, $2, 'Client is difficult — keep it tight', true)`, [task2, manager]);
ok((await as(designer, `select count(*)::int c from task_comments where task_id = $1 and is_internal`, [task2])).rows[0].c === 0, 'internal manager notes hidden from employees');
ok(!!(await fails(designer, `insert into task_comments (task_id, author_id, body, is_internal) values ($1, $2, 'x', true)`, [task2, designer])), 'employees cannot post internal notes');
// team lead scope
ok((await as(lead, `select count(*)::int c from tasks where id = $1`, [task2])).rows[0].c === 1, 'team lead sees tasks of their team member');
ok((await as(lead, `select count(*)::int c from tasks where id = $1`, [task1])).rows[0].c === 0, 'team lead cannot see tasks outside their team');

// ------------------------------------------------------------------ Scenario 11
section('Scenario 11 — Admin reassigns a task');
ok(!!(await fails(designer, `select reassign_task($1, $2)`, [task2, editor])), 'employee cannot reassign');
await as(manager, `select reassign_task($1, $2, $3::uuid[])`, [task2, editor, [lead]]);
const as11 = (await sys(`select profile_id, is_primary from task_assignees where task_id = $1 order by is_primary desc`, [task2])).rows;
ok(as11.length === 2 && as11[0].profile_id === editor && as11[0].is_primary, 'editor is new primary owner, Kiran collaborator');
ok((await as(designer, `select count(*)::int c from tasks where id = $1`, [task2])).rows[0].c === 0, 'previous assignee loses access');
ok((await notifs(designer, 'task.reassigned')).length === 1, 'previous assignee notified');
ok((await notifs(editor, 'task.reassigned')).length === 1, 'new assignee notified "Task reassigned to you"');
ok((await sys(`select count(*)::int c from activity_logs where task_id = $1 and action = 'task.reassigned'`, [task2])).rows[0].c === 1, 'reassignment logged');

// ------------------------------------------------------------------ Scenario 12
section('Scenario 12 — Overdue detection');
const past = new Date(Date.now() - 3 * 3600e3).toISOString();
const late = (await as(manager, `select create_task($1::jsonb) as id`, [JSON.stringify({
  title: 'Birthday creative', category_id: cat['static-graphic'], assignee_ids: [designer], deadline: past, priority: 'urgent' })])).rows[0].id;
const jobs = (await as(designer, `select run_scheduled_jobs() r`)).rows[0].r;
ok(jobs.overdue_flagged >= 1, `scheduled job flagged ${jobs.overdue_flagged} overdue task(s)`);
ok((await notifs(designer, 'task.overdue')).length === 1, 'assignee notified of overdue task');
ok((await notifs(manager, 'task.overdue')).length === 1, 'manager notified of overdue task');
const again = (await as(designer, `select run_scheduled_jobs() r`)).rows[0].r;
ok(again.overdue_flagged === 0, 'overdue notifications are sent once (idempotent)');
const st12 = (await as(manager, `select overdue from task_stats()`)).rows[0];
ok(Number(st12.overdue) === 1, 'overdue count appears in dashboard stats');
const dueSoon = (await sys(`select reminder_sent_at from tasks where id = $1`, [task2])).rows[0];
ok(!!dueSoon.reminder_sent_at, '24h deadline reminder sent for task due soon');
await as(manager, `update tasks set deadline = now() + interval '2 days', priority = 'urgent' where id = $1`, [late]);
ok((await notifs(designer, 'deadline.changed')).length === 1, 'deadline change notifies assignee');
ok((await sys(`select overdue_notified_at from tasks where id = $1`, [late])).rows[0].overdue_notified_at === null, 'moving the deadline clears the overdue flag');

// ------------------------------------------------------------------ Extras
section('Extras — audit trail, clarification, mentions, permissions');
const timeline = (await as(editor, `select action from activity_logs where task_id = $1 order by id`, [task1])).rows.map(r => r.action);
for (const a of ['task.created', 'assignee.added', 'status.changed', 'work.submitted', 'revision.requested', 'task.approved'])
  ok(timeline.includes(a), `timeline contains ${a}`);
const statusLog = (await sys(`select count(*)::int c from activity_logs where task_id = $1 and action = 'status.changed' and actor_id is not null`, [task1])).rows[0].c;
ok(statusLog >= 6, `every status change recorded with user + time (${statusLog} entries)`);
await as(editor, `insert into task_comments (task_id, author_id, body, kind) values ($1, $2, 'Which font should the captions use?', 'clarification')`, [task2, editor]);
ok((await notifs(manager, 'clarification.requested')).length === 1, 'clarification request notifies manager');
await as(manager, `insert into task_comments (task_id, author_id, body, mentions) values ($1, $2, '@Kiran please check', $3::uuid[])`, [task2, manager, [lead]]);
ok((await notifs(lead, 'comment.mention')).length === 1, '@mention notifies the mentioned person');
await as(owner, `insert into role_permissions values ('employee', 'tasks.create')`);
ok(!(await fails(editor, `select create_task($1::jsonb)`, [JSON.stringify({ title: 'Self draft', category_id: cat['other'], status: 'draft' })])),
  'super admin can customise role permissions (employee granted tasks.create)');
ok(!!(await fails(editor, `select create_task($1::jsonb)`, [JSON.stringify({ title: 'Assign', category_id: cat['other'], assignee_ids: [designer], deadline })])),
  '…but still cannot assign without tasks.assign');
await as(owner, `update profiles set notification_prefs = jsonb_set(notification_prefs, '{types,task.urgent}', 'false') where id = $1`, [designer]).catch(() => {});
await as(designer, `update profiles set notification_prefs = jsonb_set(notification_prefs, '{types}', '{"task.urgent": false}') where id = $1`, [designer]);
const before = (await notifs(designer, 'task.urgent')).length;
await as(manager, `update tasks set priority = 'normal' where id = $1`, [late]);
await as(manager, `update tasks set priority = 'urgent' where id = $1`, [late]);
ok((await notifs(designer, 'task.urgent')).length === before, 'notification preferences are respected');
ok(!!(await fails(owner, `update profiles set role_id = 'employee' where id = $1`, [owner])), 'last super admin cannot be demoted');
const purge = (await as(owner, `select purge_demo_data() r`)).rows[0].r;
ok(purge.tasks_deleted === 0, 'purge_demo_data only removes rows flagged as demo');


// ------------------------------------------------------------------ Push notifications
section('Push notifications');
const ep = 'https://fcm.googleapis.com/fcm/send/test-endpoint-1';
await as(editor, `select register_push_subscription($1, 'p256dh-key-value-xyz', 'auth-key-1', 'test-agent')`, [ep]);
ok((await as(editor, `select count(*)::int c from push_subscriptions`)).rows[0].c === 1, 'employee registered this device');
ok((await as(designer, `select count(*)::int c from push_subscriptions`)).rows[0].c === 0, 'other employees cannot see that subscription');
ok(!!(await fails(editor, `insert into push_subscriptions (profile_id, endpoint, p256dh, auth) values ($1, 'https://x.test/e', 'k', 'a')`, [designer])),
  'cannot register a device for someone else directly');
ok(!!(await fails(editor, `select register_push_subscription('http://insecure.test', 'k123456789', 'a12345678')`)), 'non-https endpoints are rejected');
await as(designer, `select register_push_subscription($1, 'p256dh-key-value-xyz', 'auth-key-2', 'shared phone')`, [ep]);
const owner2 = (await sys(`select profile_id from push_subscriptions where endpoint = $1`, [ep])).rows[0].profile_id;
ok(owner2 === designer, 'a shared phone moves to whoever signed in last');
const before2 = (await sys(`select count(*)::int c from notifications where recipient_id = $1`, [designer])).rows[0].c;
await as(manager, `insert into task_comments (task_id, author_id, body, kind) values ($1, $2, 'Looks good, small fix', 'feedback')`, [late, manager]);
ok((await sys(`select count(*)::int c from notifications where recipient_id = $1`, [designer])).rows[0].c === before2 + 1,
  'notifications still created when push is not available (webhook never blocks)');
ok(!!(await fails(editor, `select get_push_config()`)), 'signing key is not readable by signed-in users');
await as(designer, `delete from push_subscriptions where endpoint = $1`, [ep]);
ok((await sys(`select count(*)::int c from push_subscriptions`)).rows[0].c === 0, 'user can turn notifications off (delete own device)');


// ------------------------------------------------------------------ Team chat
section('Team chat');
const general = (await sys(`select id from chat_channels where is_default`)).rows[0].id;
ok((await sys(`select count(*)::int c from chat_members where channel_id = $1`, [general])).rows[0].c ===
   (await sys(`select count(*)::int c from profiles`)).rows[0].c, 'everyone is in #general automatically');
const latecomer = await createUser('new@nthlift.com', 'Nadia New', 'employee');
ok((await as(latecomer, `select is_chat_member($1) m`, [general])).rows[0].m === true, 'new team members join #general automatically');

const m1 = (await as(editor, `select * from chat_send($1, 'Morning team! @Anu can you check the reel?', '[]', array[$2::uuid])`, [general, designer])).rows[0];
ok(!!m1.id, 'employee posted in #general');
ok((await as(manager, `select count(*)::int c from chat_messages where channel_id = $1`, [general])).rows[0].c === 1, 'teammates can read #general');
ok((await notifs(designer, 'chat.mention')).length === 1, '@mention notifies the person mentioned');
ok((await notifs(manager, 'chat.mention')).length === 0, 'people who were not mentioned are not notified');
await as(editor, `select chat_send($1, 'and @Anu the carousel too', '[]', array[$2::uuid])`, [general, designer]);
ok((await notifs(designer, 'chat.mention')).length === 1, 'repeat mentions do not pile up while the first is unread');
ok((await as(designer, `select unread from chat_overview() where channel_id = $1`, [general])).rows[0].unread === 2, 'unread count shows 2 new messages');
ok((await as(designer, `select chat_unread_count() c`)).rows[0].c === 1, 'sidebar badge counts 1 conversation with unread messages');
await as(designer, `select chat_mark_read($1)`, [general]);
ok((await as(designer, `select unread from chat_overview() where channel_id = $1`, [general])).rows[0].unread === 0, 'opening the chat marks it read');
ok((await notifs(designer, 'chat.mention')).every((n) => n.read_at), 'opening the chat clears its notifications');

const dm = (await as(manager, `select chat_open_dm($1) id`, [editor])).rows[0].id;
ok((await as(editor, `select chat_open_dm($1) id`, [manager])).rows[0].id === dm, 'direct message reuses the same conversation both ways');
await as(manager, `select chat_send($1, 'Can you join a call at 4?')`, [dm]);
ok((await notifs(editor, 'chat.dm')).length === 1 && (await notifs(editor, 'chat.dm'))[0].link === `/chat/${dm}`, 'direct message notifies the other person with a link to the chat');
ok((await as(designer, `select count(*)::int c from chat_messages where channel_id = $1`, [dm])).rows[0].c === 0, 'others cannot read a direct message');
ok(!!(await fails(designer, `select chat_send($1, 'hi')`, [dm])), 'others cannot post into a direct message');
ok(!!(await fails(designer, `insert into chat_messages (channel_id, author_id, body) values ($1, $2, 'sneaky')`, [general, designer])), 'messages can only be sent through chat_send');
ok(!!(await fails(editor, `select chat_notify($1, $2, 'chat.dm', 'fake', 'fake', $3)`, [designer, general, editor])), 'nobody can create fake chat notifications directly');
await as(editor, `select chat_mark_read($1)`, [dm]);
await as(manager, `select chat_send($1, 'Thanks!')`, [dm]);
ok((await notifs(editor, 'chat.dm')).filter((n) => !n.read_at).length === 0, 'no phone alert while the person has the chat open');

const priv = (await as(manager, `select chat_create_channel('Aliya Makeover Shoot!', 'Client channel', true, array[$1::uuid]) id`, [designer])).rows[0].id;
ok((await sys(`select name from chat_channels where id = $1`, [priv])).rows[0].name === 'aliya-makeover-shoot', 'channel names are tidied to #aliya-makeover-shoot');
ok((await as(editor, `select count(*)::int c from chat_overview() where channel_id = $1`, [priv])).rows[0].c === 0, 'private channels are hidden from non-members');
ok(!!(await fails(editor, `select chat_join($1)`, [priv])), 'cannot join a private channel without being added');
const pub = (await as(designer, `select chat_create_channel('reels', null, false) id`)).rows[0].id;
ok((await as(editor, `select is_member from chat_overview() where channel_id = $1`, [pub])).rows[0].is_member === false, 'public channels are listed for everyone to join');
await as(editor, `select chat_join($1)`, [pub]);
ok((await as(editor, `select is_chat_member($1) m`, [pub])).rows[0].m, 'employee joined a public channel');
ok(!!(await fails(editor, `select chat_remove_member($1, $2)`, [pub, designer])), 'only channel admins can remove people');
ok(!!(await fails(editor, `select chat_leave($1)`, [general])), 'nobody can leave #general');
ok(!!(await fails(manager, `select chat_create_channel('reels')`)), 'duplicate channel names are rejected');

const m2 = (await as(editor, `select (chat_send($1, 'typo heer')).id`, [pub])).rows[0].id;
ok(!!(await fails(designer, `select chat_edit_message($1, 'hacked')`, [m2])), 'cannot edit someone else\'s message');
await as(editor, `select chat_edit_message($1, 'typo here')`, [m2]);
ok((await as(designer, `select body, edited_at from chat_messages where id = $1`, [m2])).rows[0].edited_at !== null, 'author edited their message');
await as(editor, `select chat_delete_message($1)`, [m2]);
ok((await as(designer, `select body, deleted_at from chat_messages where id = $1`, [m2])).rows[0].body === '', 'author deleted their message');
ok(!!(await fails(editor, `select chat_send($1, '', '[{"storage_path":"someone-else/x.png","file_name":"x.png"}]')`, [pub])), 'attachments must be stored in this conversation\'s folder');
await as(editor, `select chat_send($1, '', $2::jsonb)`, [pub, JSON.stringify([{ storage_path: `${pub}/ab12-brief.pdf`, file_name: 'brief.pdf', mime_type: 'application/pdf', size_bytes: 1200 }])]);
ok((await as(designer, `select last_body from chat_overview() where channel_id = $1`, [pub])).rows[0].last_body === '📎 brief.pdf', 'file-only messages show the file name in the list');
await sys(`update profiles set is_active = false where id = $1`, [latecomer]);
ok((await as(latecomer, `select count(*)::int c from chat_messages`)).rows[0].c === 0, 'deactivated people can no longer read chat');


// ------------------------------------------------------------------ Project files on assignment
section('Project files');
const tp = (await as(manager, `select create_task($1::jsonb) as id`, [JSON.stringify({
  title: 'Carousel from shoot', category_id: cat['other'], assignee_ids: [editor], deadline,
  reference_links: [{ url: 'https://www.instagram.com/p/abc/' }],
  project_links: [{ url: 'https://drive.google.com/drive/folders/photos', name: 'Photos' }, { url: 'https://drive.google.com/drive/folders/videos' }],
})])).rows[0].id;
const sections = (await as(editor, `select section::text s, external_url from task_attachments where task_id = $1 order by created_at`, [tp])).rows;
ok(sections.filter((r) => r.s === 'project').length === 2, 'project file links are saved on the task (2 Drive folders)');
ok(sections.filter((r) => r.s === 'reference').length === 1, 'reference link is saved separately from project files');
ok(!!(await fails(editor, `insert into task_attachments (task_id, uploaded_by, section, kind, file_name, external_url) values ($1, $2, 'project', 'link', 'x', 'https://x.com')`, [tp, editor])), 'assignees cannot change the project files (managers only)');


section('Google Drive storage secrets');
ok(!!(await fails(manager, `select get_google_drive_credentials()`)), 'signed-in users cannot read the Drive connection token');
ok(!!(await fails(manager, `select save_google_drive_connection('x', 'a@b.com', 'root')`)), 'signed-in users cannot change the Drive connection');
ok(!!(await fails(manager, `select * from drive_folders`)), 'signed-in users cannot read the Drive folder map');
ok((await as(editor, `select drive_enabled from company_settings`)).rows[0].drive_enabled === false, 'everyone can see whether Drive storage is on (it starts off)');

section('Voice notes in comments');
{
  const vc = (await as(editor, `insert into task_comments (task_id, author_id, body) values ($1, $2, '🎤 Voice note') returning id`, [task2, editor])).rows[0].id;
  await as(editor, `insert into task_attachments (task_id, uploaded_by, section, kind, file_name, storage_path, mime_type, size_bytes, comment_id, duration_ms, waveform)
    values ($1::uuid, $2, 'working', 'file', 'Voice note.m4a', $1::text || '/gdrive/abc123/Voice_note.m4a', 'audio/mp4', 48000, $3, 12400, '{10,50,100,30}')`, [task2, editor, vc]);
  const v = (await as(manager, `select duration_ms, waveform from task_attachments where comment_id = $1`, [vc])).rows[0];
  ok(v && v.duration_ms === 12400 && v.waveform.length === 4, 'a voice note keeps its length and waveform, and the reviewer can see it');
  ok(!!(await fails(editor, `insert into task_attachments (task_id, uploaded_by, section, kind, file_name, storage_path, comment_id, duration_ms)
    values ($1::uuid, $2, 'working', 'file', 'x.m4a', $1::text || '/x.m4a', $3, -5)`, [task2, editor, vc])), 'a negative voice-note length is rejected');
  ok(!!(await fails(editor, `insert into task_attachments (task_id, uploaded_by, section, kind, file_name, storage_path, comment_id, waveform)
    values ($1::uuid, $2, 'working', 'file', 'x.m4a', $1::text || '/x.m4a', $3, array_fill(1::smallint, array[65]))`, [task2, editor, vc])), 'a waveform longer than 64 bars is rejected');
  ok((await as(designer, `select count(*)::int c from task_attachments where comment_id = $1`, [vc])).rows[0].c === 0, 'people outside the task cannot see its voice notes');
}

section('Voice notes in Team Chat');
{
  const att = (p) => JSON.stringify([{ storage_path: p, file_name: 'Voice note.m4a', mime_type: 'audio/mp4', size_bytes: 9000, duration_ms: 8200, waveform: [5, 40, 100, 250, -3, 60] }]);
  const vm = (await as(editor, `select * from chat_send($1, '', $2::jsonb)`, [general, att(`${general}/gdrive/abcdefghijk/Voice_note.m4a`)])).rows[0];
  const a = vm.attachments[0];
  ok(a.duration_ms === 8200 && a.waveform.length === 5 && Math.max(...a.waveform) === 100, 'a chat voice note keeps its length, and waveform bars are capped at 100 (bad ones dropped)');
  const ov = (await as(manager, `select last_body from chat_overview() where channel_id = $1`, [general])).rows[0];
  ok(ov.last_body === '🎤 Voice note', 'the conversation list shows "🎤 Voice note"');
  ok(!!(await fails(editor, `select chat_send($1, '', $2::jsonb)`, [general, att(`${dm}/gdrive/abcdefghijk/x.m4a`)])), 'a voice note from another conversation is rejected');
  const bad = (await as(editor, `select * from chat_send($1, '', $2::jsonb)`, [general, JSON.stringify([{ storage_path: `${general}/x.m4a`, file_name: 'x', duration_ms: 'lots', waveform: 'no' }])])).rows[0];
  ok(!('duration_ms' in bad.attachments[0]) && !('waveform' in bad.attachments[0]), 'junk voice-note details are dropped');
}

section('Assignment tracking — Assigned By / Assigned To');
{
  const safna = await createUser('safna@nthlift.com', 'Safna Rahman', 'admin');
  const dotm = await createUser('dotm@nthlift.com', 'DOTM', 'employee');
  const e3 = await createUser('e3@nthlift.com', 'Emp Three', 'employee');
  const e4 = await createUser('e4@nthlift.com', 'Emp Four', 'employee');
  const e5 = await createUser('e5@nthlift.com', 'Emp Five', 'employee');
  const mk = async (who, to, title) => (await as(who, `select create_task($1::jsonb) as id`, [JSON.stringify({
    title, category_id: cat['other'], primary_assignee_id: to, assignee_ids: [to], deadline })])).rows[0].id;

  // Scenario 1 — Safna assigns to DOTM
  const s1 = await mk(safna, dotm, 'Instagram Carousel Design');
  const r1 = (await sys(`select assigned_by, assigned_at, status from tasks where id = $1`, [s1])).rows[0];
  ok(r1.assigned_by === safna && r1.assigned_at, 'S1: Assigned By is Safna and the assignment time is stamped automatically');
  ok((await as(dotm, `select count(*)::int c from tasks t join task_assignees a on a.task_id = t.id where a.profile_id = $1 and t.id = $2`, [dotm, s1])).rows[0].c === 1, "S1: the task is in DOTM's My Tasks");
  ok((await as(safna, `select count(*)::int c from tasks where assigned_by = $1 and id = $2`, [safna, s1])).rows[0].c === 1, "S1: the task is in Safna's Assigned Tasks");
  ok((await as(manager, `select count(*)::int c from tasks where id = $1`, [s1])).rows[0].c === 1, 'S1: the task is in All Tasks');

  // Scenario 2 — five tasks to five different people
  const five = [];
  for (const [to, t] of [[dotm, 'A'], [e3, 'B'], [e4, 'C'], [e5, 'D'], [designer, 'E']]) five.push(await mk(safna, to, `Safna task ${t}`));
  const mine = (await as(safna, `select t.id, a.profile_id from tasks t join task_assignees a on a.task_id = t.id and a.is_primary where t.assigned_by = $1`, [safna])).rows;
  ok(mine.length === 6, "S2: all of Safna's tasks (1 + 5) show under her Assigned Tasks");
  const want = { [five[0]]: dotm, [five[1]]: e3, [five[2]]: e4, [five[3]]: e5, [five[4]]: designer };
  ok(five.every((id) => mine.find((m) => m.id === id)?.profile_id === want[id]), 'S2: each shows the right person as Assigned To');

  // Scenario 3 — another manager assigns to DOTM
  const s3 = await mk(manager, dotm, 'Reel cut-down');
  ok((await sys(`select assigned_by from tasks where id = $1`, [s3])).rows[0].assigned_by === manager, "S3: the other manager's name is Assigned By");
  ok((await as(safna, `select count(*)::int c from tasks where assigned_by = $1 and id = $2`, [safna, s3])).rows[0].c === 0, "S3: it is not in Safna's Assigned Tasks");

  // Assigned By cannot be changed by hand — not by the employee, not by an admin
  ok(!!(await fails(dotm, `update tasks set assigned_by = $2 where id = $1`, [s1, dotm])), 'an employee cannot change Assigned By');
  ok(!!(await fails(manager, `update tasks set assigned_by = $2, assigned_at = now() where id = $1`, [s1, manager])), 'an admin cannot change Assigned By either');

  // Scenario 4 — DOTM completes; Assigned By stays
  await as(dotm, `select change_task_status($1, 'acknowledged')`, [s1]);
  await as(dotm, `select change_task_status($1, 'in_progress')`, [s1]);
  const sub = (await as(dotm, `select submit_work($1, 'Done', $2::jsonb) as id`, [s1, JSON.stringify([
    { kind: 'file', file_name: 'carousel.png', storage_path: `${s1}/final/carousel.png`, mime_type: 'image/png', size_bytes: 1000 }])])).rows[0].id;
  await as(safna, `select review_submission($1, 'approve', 'Nice')`, [sub]);
  const r4 = (await sys(`select status, assigned_by, assigned_at, completed_at from tasks where id = $1`, [s1])).rows[0];
  ok(r4.status === 'completed' && r4.completed_at, 'S4: the task is Completed with a completion date');
  ok(r4.assigned_by === safna && r4.assigned_at.getTime() === r1.assigned_at.getTime(), 'S4: Assigned By and the assignment date are unchanged');

  // Reassignment keeps the original assigner and records who handed it over
  await as(manager, `select reassign_task($1, $2)`, [five[1], e4]);
  const rr = (await sys(`select t.assigned_by, a.assigned_by as handed_by from tasks t join task_assignees a on a.task_id = t.id and a.is_primary where t.id = $1`, [five[1]])).rows[0];
  ok(rr.assigned_by === safna && rr.handed_by === manager, 'reassigning keeps Safna as Assigned By and records Maya as the person who handed it to the new owner');

  // A team lead sees the tasks they handed to someone, even though they did not create them
  await sys(`update task_assignees set assigned_by = $2 where task_id = $1 and is_primary`, [five[3], lead]);
  ok((await as(lead, `select count(*)::int c from tasks where id = $1`, [five[3]])).rows[0].c === 1, 'whoever handed a task to someone can see it');
  ok((await as(e3, `select count(*)::int c from tasks where id = $1`, [s3])).rows[0].c === 0, "employees still cannot see other people's tasks");

  // Scenario 5 — reviewer view: every task has an assigner and a recipient
  const all = (await as(manager, `select t.id, t.assigned_by, (select count(*) from task_assignees a where a.task_id = t.id) n from tasks t where t.status <> 'draft'`)).rows;
  ok(all.length > 0 && all.every((t) => t.assigned_by && Number(t.n) > 0), 'S5: every assigned task has both an Assigned By and an Assigned To');
}

section('Storage — per-client access');
{
  const stA = (await sys(`insert into clients (name) values ('Storage Client A') returning id`)).rows[0].id;
  const stB = (await sys(`insert into clients (name) values ('Storage Client B') returning id`)).rows[0].id;
  const rootA = (await sys(`insert into storage_folders (client_id, name, is_root, drive_id) values ($1, 'Storage Client A', true, 'rootA_drive_id') returning id`, [stA])).rows[0].id;
  const rootB = (await sys(`insert into storage_folders (client_id, name, is_root, drive_id) values ($1, 'Storage Client B', true, 'rootB_drive_id') returning id`, [stB])).rows[0].id;
  const vidA = (await sys(`insert into storage_folders (client_id, parent_id, name, drive_id) values ($1, $2, 'Videos', 'vidA_drive') returning id`, [stA, rootA])).rows[0].id;
  const janA = (await sys(`insert into storage_folders (client_id, parent_id, name, drive_id) values ($1, $2, 'January 2027', 'janA_drive') returning id`, [stA, vidA])).rows[0].id;
  await sys(`insert into storage_files (client_id, folder_id, drive_id, name, mime_type, size_bytes) values ($1, $2, 'fileA1', 'reel.mp4', 'video/mp4', 1000), ($1, $3, 'fileA2', 'logo.png', 'image/png', 250)`, [stA, janA, rootA]);
  await sys(`insert into storage_files (client_id, folder_id, drive_id, name, mime_type, size_bytes) values ($1, $2, 'fileB1', 'b.pdf', 'application/pdf', 500)`, [stB, rootB]);

  ok(!!(await sysFails(`insert into storage_folders (client_id, name, is_root, drive_id) values ($1, 'dup root', true, 'x2')`, [stA])), 'a client can only ever have one root folder');
  ok(!!(await sysFails(`insert into storage_folders (client_id, parent_id, name, drive_id) values ($1, $2, 'videos', 'x3')`, [stA, rootA])), 'two folders with the same name cannot sit side by side');

  const count = async (who, table, client) => (await as(who, `select count(*)::int c from ${table} where client_id = $1`, [client])).rows[0].c;
  ok(await count(manager, 'storage_files', stA) === 2 && await count(manager, 'storage_files', stB) === 1, 'an admin (Manage storage) sees every client');
  ok(await count(editor, 'storage_files', stA) === 0 && await count(editor, 'storage_folders', stA) === 0, 'a team member with no access sees nothing');

  await sys(`insert into storage_access (client_id, profile_id, level) values ($1, $2, 'viewer')`, [stA, editor]);
  ok(await count(editor, 'storage_files', stA) === 2 && await count(editor, 'storage_files', stB) === 0, 'a viewer of Client A sees only Client A');
  ok((await as(editor, `select storage_can($1, 'viewer') v, storage_can($1, 'editor') e`, [stA])).rows[0].v === true
     && (await as(editor, `select storage_can($1, 'editor') e`, [stA])).rows[0].e === false, 'a viewer can view but not edit');
  await sys(`update storage_access set level = 'editor' where client_id = $1 and profile_id = $2`, [stA, editor]);
  ok((await as(editor, `select storage_can($1, 'editor') e, storage_can($1, 'manager') m`, [stA])).rows[0].e === true, 'an editor can edit');
  ok((await as(editor, `select storage_level($1, $2) l`, [stA, manager])).rows[0].l === null, "nobody can look up someone else's access");

  ok(!!(await fails(editor, `insert into storage_files (client_id, folder_id, drive_id, name) values ($1, $2, 'evil', 'x')`, [stA, rootA])), 'users cannot write storage rows directly (only the server can)');
  ok(!!(await fails(editor, `update storage_files set name = 'x' where client_id = $1`, [stA])), 'users cannot rename rows directly');
  ok(!!(await fails(editor, `insert into storage_access (client_id, profile_id, level) values ($1, $2, 'editor')`, [stB, editor])), 'users cannot grant themselves access');

  const stats = (await as(manager, `select * from storage_client_stats() where client_id = $1`, [stA])).rows[0];
  ok(stats && Number(stats.files) === 2 && Number(stats.folders) === 2 && Number(stats.bytes) === 1250 && stats.root_id === rootA, 'dashboard totals per client are right');
  ok((await as(editor, `select count(*)::int c from storage_client_stats() where client_id in ($1, $2)`, [stA, stB])).rows[0].c === 1, 'the dashboard lists only clients you can open');
  ok((await as(editor, `select storage_folder_path($1) p`, [janA])).rows[0].p === 'Storage Client A / Videos / January 2027', 'search results can show the folder path');
  ok((await as(designer, `select storage_folder_path($1) p`, [janA])).rows[0].p === null, 'paths are hidden from people without access');

  await sys(`update clients set name = 'Storage Client A Renamed' where id = $1`, [stA]);
  const root = (await sys(`select name, drive_id from storage_folders where id = $1`, [rootA])).rows[0];
  ok(root.name === 'Storage Client A Renamed' && root.drive_id === 'rootA_drive_id', 'renaming a client renames its root folder and keeps the same Drive folder id');

  await sys(`update clients set is_active = false where id = $1`, [stA]);
  ok(await count(editor, 'storage_files', stA) === 0 && await count(manager, 'storage_files', stA) === 2, 'archived client: files kept, only admins can open them');
  await sys(`update clients set is_active = true where id = $1`, [stA]);
  ok(await count(editor, 'storage_files', stA) === 2, 'restoring the client restores access');
}

console.log(results.join('\n'));
console.log(`\n${passed} passed, ${failed} failed`);
await db.end();
process.exit(failed ? 1 : 0);
