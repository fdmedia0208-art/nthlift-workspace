import Link from 'next/link';
import { Building2, Globe, User } from 'lucide-react';
import { requirePermission, can } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { Card, EmptyState, PageHeader } from '@/components/ui/primitives';
import { ClientFormButton } from './client-form';
import { ClientSearch } from './client-search';

export const metadata = { title: 'Clients' };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePermission('clients.manage', 'tasks.view_all');
  const sp = await searchParams;
  const supabase = await createClient();
  let q = supabase.from('clients').select('id, name, logo_url, contact_person, website, is_active, account_manager:profiles!clients_account_manager_id_fkey(full_name)').order('name');
  if (sp.q) q = q.ilike('name', `%${sp.q.replace(/[%,()]/g, ' ')}%`);
  if (sp.archived !== '1') q = q.eq('is_active', true);
  const [{ data: clients }, { data: counts }] = await Promise.all([
    q,
    supabase.from('tasks').select('client_id, status').neq('status', 'draft').not('client_id', 'is', null).limit(10000),
  ]);
  const stat = new Map<string, { total: number; open: number }>();
  for (const t of (counts ?? []) as { client_id: string; status: string }[]) {
    const s = stat.get(t.client_id) ?? { total: 0, open: 0 };
    s.total++;
    if (!['approved', 'completed'].includes(t.status)) s.open++;
    stat.set(t.client_id, s);
  }
  const canManage = can(session, 'clients.manage');

  return (
    <div>
      <PageHeader title="Clients" description={`${clients?.length ?? 0} client${clients?.length === 1 ? '' : 's'}`} actions={canManage && <ClientFormButton />} />
      <div className="mb-4"><ClientSearch /></div>
      {!clients?.length ? (
        <Card><EmptyState icon={<Building2 className="h-5 w-5" />} title="No clients yet" description="Add your first client to start assigning work to it." action={canManage && <ClientFormButton />} /></Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {clients.map((c: { id: string; name: string; logo_url: string | null; contact_person: string | null; website: string | null; is_active: boolean; account_manager: { full_name: string } | { full_name: string }[] | null }) => {
            const s = stat.get(c.id) ?? { total: 0, open: 0 };
            const am = Array.isArray(c.account_manager) ? c.account_manager[0] : c.account_manager;
            return (
              <Link key={c.id} href={`/clients/${c.id}`} className="card flex gap-4 p-4 transition-shadow hover:shadow-md">
                {c.logo_url
                  ? <img src={c.logo_url} alt="" className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 object-contain" /> // eslint-disable-line @next/next/no-img-element
                  : <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-lg font-semibold text-navy-800">{c.name[0]}</div>}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2"><span className="truncate font-semibold text-slate-900">{c.name}</span>{!c.is_active && <span className="text-xs text-slate-400">Archived</span>}</div>
                  <div className="mt-0.5 space-y-0.5 text-xs text-slate-500">
                    {c.contact_person && <div className="flex items-center gap-1"><User className="h-3 w-3" />{c.contact_person}</div>}
                    {c.website && <div className="flex items-center gap-1 truncate"><Globe className="h-3 w-3" />{c.website.replace(/^https?:\/\//, '')}</div>}
                    {am && <div>AM: {am.full_name}</div>}
                  </div>
                  <div className="mt-2 flex gap-4 text-xs"><span><b className="text-slate-900">{s.total}</b> tasks</span><span><b className="text-slate-900">{s.open}</b> open</span></div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
