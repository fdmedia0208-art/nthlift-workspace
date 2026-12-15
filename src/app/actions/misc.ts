'use server';

import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ensureClientRoots } from '@/lib/storage';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getSession, can } from '@/lib/session';
import type { ActionResult } from '@/lib/types';
import { friendlyDbError, normalizePhone } from '@/lib/utils';

/* ------------------------------------------------------------------ auth */
export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/login');
}

/* ------------------------------------------------------------------ notifications */
export async function markNotificationsReadAction(ids?: string[]): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Please sign in again.' };
  const supabase = await createClient();
  let q = supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('recipient_id', session.userId).is('read_at', null);
  if (ids?.length) q = q.in('id', ids);
  const { error } = await q;
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function listNotificationsAction(limit = 15) {
  const session = await getSession();
  if (!session) return { items: [], unread: 0 };
  const supabase = await createClient();
  const [{ data }, { count }] = await Promise.all([
    supabase.from('notifications').select('id, type, title, body, link, read_at, created_at, task_id')
      .eq('recipient_id', session.userId).order('created_at', { ascending: false }).limit(limit),
    supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('recipient_id', session.userId).is('read_at', null),
  ]);
  return { items: data ?? [], unread: count ?? 0 };
}

/* ------------------------------------------------------------------ global search */
export async function searchAction(term: string) {
  const session = await getSession();
  if (!session || term.trim().length < 2) return { tasks: [], clients: [], people: [] };
  const supabase = await createClient();
  const t = term.trim().replace(/[%,()]/g, ' ');
  const num = Number(t.replace(/^#/, ''));
  const taskQ = supabase.from('tasks').select('id, task_number, title, status').limit(8).order('created_at', { ascending: false });
  const [tasks, clients, people] = await Promise.all([
    Number.isInteger(num) && num > 0 ? taskQ.or(`task_number.eq.${num},title.ilike.%${t}%`) : taskQ.ilike('title', `%${t}%`),
    supabase.from('clients').select('id, name').ilike('name', `%${t}%`).limit(5),
    supabase.from('profiles').select('id, full_name, job_title, avatar_url').eq('is_active', true).ilike('full_name', `%${t}%`).limit(5),
  ]);
  return { tasks: tasks.data ?? [], clients: clients.data ?? [], people: people.data ?? [] };
}

/* ------------------------------------------------------------------ profile & preferences */
const profileInput = z.object({
  full_name: z.string().trim().min(1, 'Name is required').max(120),
  phone: z.string().max(40).nullish(),
  job_title: z.string().max(80).nullish(),
  avatar_url: z.string().url().nullish().or(z.literal('')),
});

export async function updateMyProfileAction(input: z.input<typeof profileInput>): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Please sign in again.' };
  const parsed = profileInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const phone = normalizePhone(parsed.data.phone);
  if (parsed.data.phone && !phone) return { ok: false, error: 'Enter the WhatsApp number with country code, e.g. +971 50 123 4567' };
  const { error } = await supabase.from('profiles').update({ ...parsed.data, phone, avatar_url: parsed.data.avatar_url || null }).eq('id', session.userId);
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidatePath('/', 'layout');
  return { ok: true, message: 'Profile saved' };
}

export async function updateNotificationPrefsAction(prefs: { email: boolean; push?: boolean; types: Record<string, boolean> }): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Please sign in again.' };
  const supabase = await createClient();
  const { error } = await supabase.from('profiles').update({
    notification_prefs: { in_app: true, email: !!prefs.email, push: prefs.push !== false, types: prefs.types },
  }).eq('id', session.userId);
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidatePath('/settings/profile');
  return { ok: true, message: 'Preferences saved' };
}

export async function changePasswordAction(password: string): Promise<ActionResult> {
  if (password.length < 8) return { ok: false, error: 'Use at least 8 characters.' };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { ok: false, error: error.message };
  return { ok: true, message: 'Password updated' };
}

/* ------------------------------------------------------------------ clients */
async function syncStorageFolders() {
  try { await ensureClientRoots(); } catch (e) { console.error('Storage client folders', e); /* retried when Storage opens */ }
}

const clientInput = z.object({
  name: z.string().trim().min(1, 'Client name is required').max(160),
  logo_url: z.string().url().nullish().or(z.literal('')),
  contact_person: z.string().max(120).nullish(),
  email: z.string().email('Invalid email').nullish().or(z.literal('')),
  phone: z.string().max(40).nullish(),
  website: z.string().max(300).nullish(),
  description: z.string().max(5000).nullish(),
  account_manager_id: z.string().uuid().nullish().or(z.literal('')),
  brand_guidelines: z.string().max(10000).nullish(),
  brand_guidelines_url: z.string().url('Brand guidelines must be a URL').nullish().or(z.literal('')),
  reference_folder_url: z.string().url('Reference folder must be a URL').nullish().or(z.literal('')),
  notes: z.string().max(10000).nullish(),
  is_active: z.boolean().default(true),
});
export type ClientInput = z.input<typeof clientInput>;

function blankToNull<T extends Record<string, unknown>>(o: T): T {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === '' ? null : v])) as T;
}

export async function saveClientAction(id: string | null, input: ClientInput): Promise<ActionResult<{ id: string }>> {
  const session = await getSession();
  if (!session || !can(session, 'clients.manage')) return { ok: false, error: 'You do not have permission to manage clients.' };
  const parsed = clientInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const row = blankToNull(parsed.data);
  const supabase = await createClient();
  if (id) {
    const { error } = await supabase.from('clients').update(row).eq('id', id);
    if (error) return { ok: false, error: friendlyDbError(error) };
    after(syncStorageFolders); // a renamed client renames its Storage folder in Drive (same folder id)
    revalidatePath('/clients', 'layout');
    revalidatePath('/storage', 'layout');
    return { ok: true, data: { id }, message: 'Client saved' };
  }
  const { data, error } = await supabase.from('clients').insert({ ...row, created_by: session.userId }).select('id').single();
  if (error) return { ok: false, error: error.code === '23505' ? 'A client with this name already exists.' : friendlyDbError(error) };
  after(syncStorageFolders); // new client → its own folder in Storage (Videos / Images / Documents / Projects)
  revalidatePath('/', 'layout');
  return { ok: true, data: { id: data.id }, message: 'Client created' };
}

export async function deleteClientAction(id: string): Promise<ActionResult> {
  const session = await getSession();
  if (!session || !can(session, 'clients.manage')) return { ok: false, error: 'Not allowed' };
  const supabase = await createClient();
  const { count: taskCount } = await supabase.from('tasks').select('id', { count: 'exact', head: true }).eq('client_id', id);
  // files in Storage are never deleted automatically: a client with files is archived instead
  const fileCount = (await createAdminClient()?.from('storage_files').select('id', { count: 'exact', head: true }).eq('client_id', id))?.count ?? 0;
  if (fileCount) {
    const { error } = await supabase.from('clients').update({ is_active: false }).eq('id', id);
    if (error) return { ok: false, error: friendlyDbError(error) };
    revalidatePath('/clients', 'layout');
    return { ok: true, message: `Client has ${fileCount} file${fileCount === 1 ? '' : 's'} in Storage, so it was archived instead of deleted. Its files are kept.` };
  }
  if (taskCount) {
    // keep history intact: archive instead of delete
    const { error } = await supabase.from('clients').update({ is_active: false }).eq('id', id);
    if (error) return { ok: false, error: friendlyDbError(error) };
    revalidatePath('/clients', 'layout');
    return { ok: true, message: 'Client has tasks, so it was archived instead of deleted' };
  }
  const { error } = await supabase.from('clients').delete().eq('id', id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidatePath('/clients', 'layout');
  return { ok: true, message: 'Client deleted' };
}

/* ------------------------------------------------------------------ phone push notifications */
const pushSub = z.object({
  endpoint: z.string().url().startsWith('https://'),
  keys: z.object({ p256dh: z.string().min(10), auth: z.string().min(8) }),
});

export async function registerPushAction(sub: unknown, userAgent?: string): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Please sign in again.' };
  const parsed = pushSub.safeParse(sub);
  if (!parsed.success) return { ok: false, error: 'This browser returned an invalid notification subscription.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('register_push_subscription', {
    p_endpoint: parsed.data.endpoint, p_p256dh: parsed.data.keys.p256dh, p_auth: parsed.data.keys.auth,
    p_user_agent: userAgent?.slice(0, 300) ?? null,
  });
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidatePath('/settings/profile');
  return { ok: true, message: 'Notifications enabled on this device' };
}

export async function unregisterPushAction(endpoint: string): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Please sign in again.' };
  const supabase = await createClient();
  const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
  if (error) return { ok: false, error: friendlyDbError(error) };
  revalidatePath('/settings/profile');
  return { ok: true, message: 'Notifications turned off on this device' };
}

export async function sendTestPushAction(): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Please sign in again.' };
  const { sendPushToProfile } = await import('@/lib/push');
  const r = await sendPushToProfile(session.userId, {
    title: 'NthLift notifications are on',
    body: 'New tasks, revisions and approvals will appear here.',
    url: '/my-tasks',
    tag: 'nthlift-test',
  });
  if ('error' in r && r.error) return { ok: false, error: r.error };
  if (!r.sent) return { ok: false, error: 'No device is registered yet. Enable notifications first.' };
  return { ok: true, message: `Test sent to ${r.sent} device${r.sent === 1 ? '' : 's'}` };
}

export async function getMyPushDevicesAction() {
  const session = await getSession();
  if (!session) return [];
  const supabase = await createClient();
  const { data } = await supabase.from('push_subscriptions').select('endpoint, user_agent, created_at').eq('profile_id', session.userId).order('created_at', { ascending: false });
  return (data ?? []) as { endpoint: string; user_agent: string | null; created_at: string }[];
}
