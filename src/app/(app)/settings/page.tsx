import { redirect } from 'next/navigation';
import { getSession, can } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { CompanySettingsForm } from './company-form';

export const metadata = { title: 'Settings' };

export default async function CompanySettingsPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!can(session, 'settings.manage')) redirect('/settings/profile');
  const supabase = await createClient();
  const { count: demo } = await supabase.from('tasks').select('id', { count: 'exact', head: true }).eq('is_demo', true);
  return <CompanySettingsForm settings={session.settings} demoTasks={demo ?? 0} />;
}
