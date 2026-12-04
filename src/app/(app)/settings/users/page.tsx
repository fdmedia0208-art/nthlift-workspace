import { requirePermission } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { UsersManager } from './users-manager';

export const metadata = { title: 'Users & teams' };

export default async function UsersPage() {
  const session = await requirePermission('users.manage');
  const supabase = await createClient();
  const [{ data: users }, { data: roles }, { data: teams }, { data: members }] = await Promise.all([
    supabase.from('profiles').select('*').order('is_active', { ascending: false }).order('full_name'),
    supabase.from('roles').select('id, name').order('rank'),
    supabase.from('teams').select('id, name, lead_id').order('name'),
    supabase.from('team_members').select('team_id, profile_id'),
  ]);
  return (
    <UsersManager
      users={users ?? []} roles={roles ?? []} teams={teams ?? []} members={members ?? []}
      isSuperAdmin={session.profile.role_id === 'super_admin'} selfId={session.userId}
      adminConfigured={!!process.env.SUPABASE_SERVICE_ROLE_KEY}
    />
  );
}
