import { requirePermission } from '@/lib/session';
import { getLookups } from '@/lib/data';
import { TemplatesManager } from './templates-manager';

export const metadata = { title: 'Task templates' };

export default async function TemplatesPage() {
  const session = await requirePermission('templates.manage');
  const lookups = await getLookups(session.userId);
  return <TemplatesManager templates={lookups.templates} categories={lookups.categories} clients={lookups.clients} />;
}
