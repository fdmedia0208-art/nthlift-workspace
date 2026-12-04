import { requirePermission, can } from '@/lib/session';
import { getLookups } from '@/lib/data';
import { PageHeader } from '@/components/ui/primitives';
import { QuickAssignTabs } from './quick-assign-tabs';

export const metadata = { title: 'Quick Assign' };

export default async function QuickAssignPage() {
  const session = await requirePermission('tasks.create');
  const lookups = await getLookups(session.userId);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Quick Assign" description="Assign one task in seconds, or many at once with Bulk Assign." />
      <QuickAssignTabs lookups={lookups} tz={session.tz} canAssign={can(session, 'tasks.assign')} maxUploadMb={session.settings.max_upload_mb} />
    </div>
  );
}
