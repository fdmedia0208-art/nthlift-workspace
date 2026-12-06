'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getSession, can } from '@/lib/session';
import type { ActionResult, PermissionKey } from '@/lib/types';
import { friendlyDbError, normalizePhone } from '@/lib/utils';

async function guard(perm: PermissionKey) {
  const session = await getSession();
  if (!session || !can(session, perm)) return null;
  return session;
}
const denied = { ok: false as const, error: 'You do not have permission to change this.' };

/* ------------------------------------------------------------------ company */
const companyInput = z.object({
  company_name: z.string().trim().min(1).max(120),
  logo_url: z.string().url().nullish().or(z.literal('')),
  primary_color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex color like #0B1F4B'),
  accent_color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex color like #2563EB'),
  timezone: z.string().min(1),
  auto_complete_on_approval: z.boolean(),
  email_notifications_enabled: z.boolean(),
  default_weekly_capacity_hours: z.number().min(1).max(168),
  max_upload_mb: z.number().int().min(1).max(50000),
  status_labels: z.record(z.string(), z.string().max(40)).default({}),
  priority_labels: z.record(z.string(), z.string().max(40)).default({}),
});

export async function saveCompanySettingsAction(input: z.input<typeof companyInput>): Promise<ActionResult> {
  const session = await guard('settings.manage');
  if (!session) return denied;
  const parsed = companyInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  try { new Intl.DateTimeFormat('en', { timeZone: parsed.data.timezone }); } catch { return { ok: false, error: 'Unknown timezone' }; }
  const clean = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v.trim()));
  const supabase = await createClient();
  const { error } = await supabase.from('company_settings').update({
    ...parsed.data, logo_url: parsed.data.logo_url || null,
    status_labels: clean(parsed.data.status_labels), priority_labels: clean(parsed.data.priority_labels),
    updated_by: session.userId,
  }).eq('id', 1);
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidatePath('/', 'layout');
  return { ok: true, message: 'Settings saved' };
}

/* ------------------------------------------------------------------ categories */
const fieldDef = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, 'Field keys use lowercase letters, numbers and _'),
  label: z.string().min(1).max(60),
  type: z.enum(['text', 'textarea', 'number', 'select', 'url', 'date']),
  options: z.array(z.string().min(1)).optional(),
  placeholder: z.string().max(80).optional(),
});
const categoryInput = z.object({
  name: z.string().trim().min(1).max(60),
  icon: z.string().min(1).max(40),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  estimated_hours: z.number().min(0).max(500),
  complexity_weight: z.number().min(0.1).max(20),
  sort_order: z.number().int().min(0).max(9999),
  is_active: z.boolean(),
  field_schema: z.array(fieldDef).max(30),
});

export async function saveCategoryAction(id: string | null, input: z.input<typeof categoryInput>): Promise<ActionResult> {
  if (!(await guard('categories.manage'))) return denied;
  const parsed = categoryInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const keys = parsed.data.field_schema.map((f) => f.key);
  if (new Set(keys).size !== keys.length) return { ok: false, error: 'Field keys must be unique' };
  const supabase = await createClient();
  const row = { ...parsed.data };
  const { error } = id
    ? await supabase.from('task_categories').update(row).eq('id', id)
    : await supabase.from('task_categories').insert({
        ...row, slug: `${row.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36)}`,
      });
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidatePath('/', 'layout');
  return { ok: true, message: 'Category saved' };
}

export async function deleteCategoryAction(id: string): Promise<ActionResult> {
  if (!(await guard('categories.manage'))) return denied;
  const supabase = await createClient();
  const { count } = await supabase.from('tasks').select('id', { count: 'exact', head: true }).eq('category_id', id);
  if (count) {
    const { error } = await supabase.from('task_categories').update({ is_active: false }).eq('id', id);
    if (error) return { ok: false, error: friendlyDbError(error) };
    revalidatePath('/', 'layout');
    return { ok: true, message: 'Category is used by tasks, so it was deactivated' };
  }
  const { error } = await supabase.from('task_categories').delete().eq('id', id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidatePath('/', 'layout');
  return { ok: true, message: 'Category deleted' };
}

/* ------------------------------------------------------------------ templates */
const templateInput = z.object({
  name: z.string().trim().min(1).max(100),
  category_id: z.string().uuid('Choose a category'),
  client_id: z.string().uuid().nullish().or(z.literal('')),
  title: z.string().trim().min(1).max(200),
  priority: z.enum(['low', 'normal', 'high', 'urgent']),
  instructions: z.string().max(10000).nullish(),
  custom_fields: z.record(z.string(), z.string()).default({}),
  default_due_days: z.number().int().min(0).max(365).nullish(),
});

export async function saveTemplateAction(id: string | null, input: z.input<typeof templateInput>): Promise<ActionResult> {
  const session = await guard('templates.manage');
  if (!session) return denied;
  const parsed = templateInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const row = { ...parsed.data, client_id: parsed.data.client_id || null };
  const supabase = await createClient();
  const { error } = id
    ? await supabase.from('task_templates').update(row).eq('id', id)
    : await supabase.from('task_templates').insert({ ...row, created_by: session.userId });
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidatePath('/', 'layout');
  return { ok: true, message: 'Template saved' };
}

export async function deleteTemplateAction(id: string): Promise<ActionResult> {
  if (!(await guard('templates.manage'))) return denied;
  const supabase = await createClient();
  const { error } = await supabase.from('task_templates').delete().eq('id', id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidatePath('/', 'layout');
  return { ok: true, message: 'Template deleted' };
}

/* ------------------------------------------------------------------ roles & permissions */
export async function setRolePermissionAction(roleId: string, key: string, enabled: boolean): Promise<ActionResult> {
  if (!(await guard('permissions.manage'))) return denied;
  if (roleId === 'super_admin') return { ok: false, error: 'Super admin always has every permission.' };
  const supabase = await createClient();
  const { error } = enabled
    ? await supabase.from('role_permissions').upsert({ role_id: roleId, permission_key: key })
    : await supabase.from('role_permissions').delete().eq('role_id', roleId).eq('permission_key', key);
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function createRoleAction(name: string, description: string): Promise<ActionResult> {
  if (!(await guard('permissions.manage'))) return denied;
  const id = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  if (!id) return { ok: false, error: 'Enter a role name' };
  const supabase = await createClient();
  const { error } = await supabase.from('roles').insert({ id, name: name.trim(), description: description || null, rank: 5 });
  if (error) return { ok: false, error: error.code === '23505' ? 'That role already exists' : friendlyDbError(error) };
  revalidatePath('/settings/roles');
  return { ok: true, message: 'Role created' };
}

export async function deleteRoleAction(id: string): Promise<ActionResult> {
  if (!(await guard('permissions.manage'))) return denied;
  const supabase = await createClient();
  const { count } = await supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role_id', id);
  if (count) return { ok: false, error: 'Move users off this role before deleting it.' };
  const { error } = await supabase.from('roles').delete().eq('id', id).eq('is_system', false);
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidatePath('/settings/roles');
  return { ok: true, message: 'Role deleted' };
}

/* ------------------------------------------------------------------ users (Auth admin API) */
const newUserInput = z.object({
  email: z.string().email(),
  full_name: z.string().trim().min(1).max(120),
  job_title: z.string().max(80).optional(),
  role_id: z.string().min(1),
  password: z.string().min(8, 'Temporary password must be at least 8 characters').optional().or(z.literal('')),
  send_invite: z.boolean().default(false),
});

export async function createUserAction(input: z.input<typeof newUserInput>): Promise<ActionResult> {
  const session = await guard('users.manage');
  if (!session) return denied;
  const parsed = newUserInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const u = parsed.data;
  if (u.role_id === 'super_admin' && session.profile.role_id !== 'super_admin') {
    return { ok: false, error: 'Only a super admin can create another super admin.' };
  }
  const admin = createAdminClient();
  if (!admin) return { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server, so accounts cannot be created from the app yet.' };

  const meta = { full_name: u.full_name, job_title: u.job_title || null };
  const appMeta = { role: u.role_id };
  let error: { message: string } | null = null;
  if (u.send_invite || !u.password) {
    const redirectTo = `${process.env.NEXT_PUBLIC_APP_URL ?? ''}/auth/callback?next=/settings/profile`;
    const r = await admin.auth.admin.inviteUserByEmail(u.email, { data: meta, redirectTo });
    error = r.error;
    if (!error && r.data.user) await admin.auth.admin.updateUserById(r.data.user.id, { app_metadata: appMeta });
    if (!error && r.data.user) await admin.from('profiles').update({ role_id: u.role_id }).eq('id', r.data.user.id);
  } else {
    const r = await admin.auth.admin.createUser({
      email: u.email, password: u.password, email_confirm: true, user_metadata: meta, app_metadata: appMeta,
    });
    error = r.error;
  }
  if (error) return { ok: false, error: error.message };
  revalidatePath('/settings/users');
  revalidatePath('/team');
  return { ok: true, message: u.send_invite || !u.password ? 'Invitation sent' : 'User created' };
}

const userUpdate = z.object({
  role_id: z.string().min(1).optional(),
  is_active: z.boolean().optional(),
  job_title: z.string().max(80).nullish(),
  full_name: z.string().trim().min(1).max(120).optional(),
  weekly_capacity_hours: z.number().min(1).max(168).nullish(),
  phone: z.string().max(40).nullish(),
});

export async function updateUserAction(id: string, input: z.input<typeof userUpdate>): Promise<ActionResult> {
  const session = await guard('users.manage');
  if (!session) return denied;
  const parsed = userUpdate.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const patch = { ...parsed.data } as Record<string, unknown>;
  if (parsed.data.phone !== undefined) {
    const phone = normalizePhone(parsed.data.phone);
    if (parsed.data.phone && !phone) return { ok: false, error: 'Enter the WhatsApp number with country code, e.g. +971 50 123 4567' };
    patch.phone = phone;
  }
  const supabase = await createClient();
  const { error } = await supabase.from('profiles').update(patch).eq('id', id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  // keep the auth record in sync so a deactivated user cannot sign in
  const admin = createAdminClient();
  if (admin && parsed.data.is_active !== undefined) {
    await admin.auth.admin.updateUserById(id, { ban_duration: parsed.data.is_active ? 'none' : '876000h' });
  }
  if (admin && parsed.data.role_id) await admin.auth.admin.updateUserById(id, { app_metadata: { role: parsed.data.role_id } });
  revalidatePath('/', 'layout');
  return { ok: true, message: 'User updated' };
}

export async function deleteUserAction(id: string): Promise<ActionResult> {
  const session = await guard('users.manage');
  if (!session) return denied;
  if (id === session.userId) return { ok: false, error: 'You cannot delete your own account.' };
  const supabase = await createClient();
  const { data: target } = await supabase.from('profiles').select('role_id').eq('id', id).maybeSingle();
  if (target?.role_id === 'super_admin' && session.profile.role_id !== 'super_admin') return denied;
  const { count } = await supabase.from('task_assignees').select('task_id', { count: 'exact', head: true }).eq('profile_id', id);
  if (count) return { ok: false, error: 'This person has task history. Deactivate the account instead to keep records intact.' };
  const admin = createAdminClient();
  if (!admin) return { ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server.' };
  const { error } = await admin.auth.admin.deleteUser(id);
  if (error) return { ok: false, error: error.message };
  revalidatePath('/settings/users');
  return { ok: true, message: 'User deleted' };
}

export async function resetUserPasswordAction(email: string): Promise<ActionResult> {
  if (!(await guard('users.manage'))) return denied;
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${process.env.NEXT_PUBLIC_APP_URL ?? ''}/auth/callback?next=/auth/reset`,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, message: 'Password reset email sent' };
}

/* ------------------------------------------------------------------ teams */
export async function saveTeamAction(id: string | null, name: string, leadId: string | null, memberIds: string[]): Promise<ActionResult> {
  if (!(await guard('users.manage'))) return denied;
  if (!name.trim()) return { ok: false, error: 'Team name is required' };
  const supabase = await createClient();
  let teamId = id;
  if (id) {
    const { error } = await supabase.from('teams').update({ name: name.trim(), lead_id: leadId || null }).eq('id', id);
    if (error) return { ok: false, error: friendlyDbError(error) };
  } else {
    const { data, error } = await supabase.from('teams').insert({ name: name.trim(), lead_id: leadId || null }).select('id').single();
    if (error) return { ok: false, error: friendlyDbError(error) };
    teamId = data.id;
  }
  await supabase.from('team_members').delete().eq('team_id', teamId!);
  if (memberIds.length) {
    const { error } = await supabase.from('team_members').insert(memberIds.map((m) => ({ team_id: teamId, profile_id: m })));
    if (error) return { ok: false, error: friendlyDbError(error) };
  }
  revalidatePath('/settings/users');
  revalidatePath('/team');
  return { ok: true, message: 'Team saved' };
}

export async function deleteTeamAction(id: string): Promise<ActionResult> {
  if (!(await guard('users.manage'))) return denied;
  const supabase = await createClient();
  const { error } = await supabase.from('teams').delete().eq('id', id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidatePath('/settings/users');
  return { ok: true, message: 'Team deleted' };
}

/* ------------------------------------------------------------------ demo data */
export async function purgeDemoDataAction(): Promise<ActionResult> {
  if (!(await guard('settings.manage'))) return denied;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('purge_demo_data');
  if (error) return { ok: false, error: friendlyDbError(error) };
  const admin = createAdminClient();
  let users = 0;
  if (admin) {
    const { data: demo } = await admin.from('profiles').select('id').eq('is_demo', true);
    for (const u of demo ?? []) { const r = await admin.auth.admin.deleteUser(u.id); if (!r.error) users++; }
  }
  revalidatePath('/', 'layout');
  const d = data as { tasks_deleted: number; clients_deleted: number };
  return { ok: true, message: `Removed ${d.tasks_deleted} demo tasks, ${d.clients_deleted} demo clients${admin ? `, ${users} demo users` : ''}.` };
}
