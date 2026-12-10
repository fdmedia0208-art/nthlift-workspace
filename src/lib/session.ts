import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from './supabase/server';
import type { CompanySettings, PermissionKey, Profile } from './types';
import { DEFAULT_TZ } from './dates';

export const ALL_PERMISSIONS: PermissionKey[] = [
  'users.manage', 'permissions.manage', 'settings.manage', 'activity.view', 'categories.manage',
  'templates.manage', 'clients.manage', 'tasks.create', 'tasks.assign', 'tasks.reassign', 'tasks.edit_any',
  'tasks.delete', 'tasks.view_all', 'tasks.view_team', 'reviews.approve', 'reports.view', 'team.view_workload',
];

export interface Session {
  userId: string;
  profile: Profile;
  permissions: PermissionKey[];
  settings: CompanySettings;
  tz: string;
  isManager: boolean;
}

const FALLBACK_SETTINGS: CompanySettings = {
  company_name: 'NthLift', logo_url: null, primary_color: '#0B1F4B', accent_color: '#2563EB',
  timezone: DEFAULT_TZ, auto_complete_on_approval: true, email_notifications_enabled: false,
  default_weekly_capacity_hours: 40, status_labels: {}, priority_labels: {}, max_upload_mb: 500,
};

/** Loads the signed-in user, their profile, permissions and company settings (once per request). */
export const getSession = cache(async (): Promise<Session | null> => {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (!userId) return null;
  const user = { id: userId };

  // Profile + role permissions in one query, settings in parallel.
  const [{ data: row }, { data: settings }] = await Promise.all([
    supabase.from('profiles').select('*, role_perms:roles(role_permissions(permission_key))').eq('id', user.id).maybeSingle(),
    supabase.from('company_settings').select('*').eq('id', 1).maybeSingle(),
  ]);
  if (!row) return null;
  const { role_perms, ...profile } = row as Profile & { role_perms: { role_permissions: { permission_key: string }[] } | null };

  const permissions: PermissionKey[] = profile.role_id === 'super_admin'
    ? ALL_PERMISSIONS
    : (role_perms?.role_permissions ?? []).map((r) => r.permission_key as PermissionKey);
  const s = (settings as CompanySettings | null) ?? FALLBACK_SETTINGS;
  return {
    userId: user.id,
    profile: profile as Profile,
    permissions,
    settings: s,
    tz: s.timezone || DEFAULT_TZ,
    isManager: permissions.includes('tasks.view_all') || permissions.includes('tasks.view_team') || permissions.includes('reviews.approve'),
  };
});

export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!session.profile.is_active) redirect('/login?error=inactive');
  return session;
}

export function can(session: Session | null, key: PermissionKey) {
  return !!session && session.permissions.includes(key);
}

/** For pages: redirect to the dashboard when a permission is missing. */
export async function requirePermission(...keys: PermissionKey[]): Promise<Session> {
  const session = await requireSession();
  if (!keys.some((k) => session.permissions.includes(k))) redirect('/dashboard?denied=1');
  return session;
}
