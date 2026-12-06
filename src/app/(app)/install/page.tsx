import { requireSession } from '@/lib/session';
import { PageHeader } from '@/components/ui/primitives';
import { InstallGuide } from '@/components/install-app';

export const metadata = { title: 'Install the app' };

export default async function InstallPage() {
  const session = await requireSession();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Install NthLift on your phone" description="Free. Works on iPhone and Android — a home-screen app with instant task alerts." />
      <InstallGuide canShareWithTeam={session.isManager || session.permissions.includes('users.manage')} />
    </div>
  );
}
