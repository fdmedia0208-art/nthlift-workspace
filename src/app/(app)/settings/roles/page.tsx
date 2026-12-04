import { requirePermission } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { RolesMatrix } from './roles-matrix';

export const metadata = { title: 'Roles & permissions' };

export default async function RolesPage() {
  await requirePermission('permissions.manage');
  const supabase = await createClient();
  const [{ data: roles }, { data: perms }, { data: rp }] = await Promise.all([
    supabase.from('roles').select('*').order('rank'),
    supabase.from('permissions').select('*').order('category'),
    supabase.from('role_permissions').select('role_id, permission_key'),
  ]);
  return <RolesMatrix roles={roles ?? []} permissions={perms ?? []} granted={(rp ?? []).map((r: { role_id: string; permission_key: string }) => `${r.role_id}:${r.permission_key}`)} />;
}
