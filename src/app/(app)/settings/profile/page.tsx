import { requireSession } from '@/lib/session';
import { ProfileForms } from './profile-forms';

export const metadata = { title: 'Profile & notifications' };

export default async function ProfilePage() {
  const session = await requireSession();
  return <ProfileForms profile={session.profile} isManager={session.isManager} emailAllowed={session.settings.email_notifications_enabled} />;
}
