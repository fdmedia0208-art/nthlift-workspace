import { requireSession, can } from '@/lib/session';
import { PageHeader } from '@/components/ui/primitives';
import { SettingsNav } from './settings-nav';

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const items = [
    { href: '/settings/profile', label: 'Profile & notifications', show: true },
    { href: '/settings', label: 'Company', show: can(session, 'settings.manage') },
    { href: '/settings/users', label: 'Users & teams', show: can(session, 'users.manage') },
    { href: '/settings/roles', label: 'Roles & permissions', show: can(session, 'permissions.manage') },
    { href: '/settings/categories', label: 'Task categories', show: can(session, 'categories.manage') },
    { href: '/settings/templates', label: 'Task templates', show: can(session, 'templates.manage') },
    { href: '/settings/integrations', label: 'Integrations & storage', show: can(session, 'settings.manage') },
    { href: '/settings/activity', label: 'Activity log', show: can(session, 'activity.view') },
  ].filter((i) => i.show);
  return (
    <div>
      <PageHeader title="Settings" />
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <SettingsNav items={items} />
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
