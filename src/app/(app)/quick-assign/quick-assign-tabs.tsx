'use client';
import { LinkListInput, cleanLinkList, looksLikeUrl } from '@/components/tasks/link-list-input';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Check, Copy, Link2, MessageCircle, Plus, Trash2, Users, X, Zap, FolderOpen } from 'lucide-react';
import { Button, Card, Input, Select } from '@/components/ui/primitives';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlays';
import { TaskForm } from '@/components/tasks/task-form';
import { bulkCreateTasksAction } from '@/app/actions/tasks';
import type { Lookups } from '@/lib/data';
import type { TaskPriority } from '@/lib/types';
import { PRIORITIES, PRIORITY_META } from '@/lib/constants';
import { deadlinePreset, zonedInputToIso } from '@/lib/dates';
import { cn, linkProvider } from '@/lib/utils';
import { bulkTasksWhatsappMessage, groupTasksWhatsappMessage, whatsappShareLink } from '@/lib/whatsapp';
import { whatsappLink } from '@/lib/utils';

interface Row {
  key: number;
  title: string;
  client_id: string;
  category_id: string;
  assignee: string;
  deadline: string;
  priority: TaskPriority;
  links: string[];
  files: string[];
  error?: string;
}

interface WaGroup { personId: string; name: string; link: string | null; count: number }

export function QuickAssignTabs({ lookups, tz, canAssign, maxUploadMb }: { lookups: Lookups; tz: string; canAssign: boolean; maxUploadMb: number }) {
  return (
    <Tabs defaultValue="quick">
      <TabsList className="mb-5">
        <TabsTrigger value="quick"><Zap className="h-4 w-4" /> Quick assign</TabsTrigger>
        {canAssign && <TabsTrigger value="bulk"><Copy className="h-4 w-4" /> Bulk assign</TabsTrigger>}
      </TabsList>
      <TabsContent value="quick">
        <Card className="p-5">
          <TaskForm lookups={lookups} tz={tz} canAssign={canAssign} maxUploadMb={maxUploadMb} variant="page" />
        </Card>
      </TabsContent>
      {canAssign && (
        <TabsContent value="bulk">
          <BulkAssign lookups={lookups} tz={tz} />
        </TabsContent>
      )}
    </Tabs>
  );
}

function BulkAssign({ lookups, tz }: { lookups: Lookups; tz: string }) {
  const router = useRouter();
  const counter = React.useRef(1);
  const blank = (prev?: Row): Row => ({
    key: counter.current++, title: '', client_id: prev?.client_id ?? '', category_id: prev?.category_id ?? lookups.categories[0]?.id ?? '',
    assignee: '', deadline: prev?.deadline ?? deadlinePreset('tomorrow', tz), priority: prev?.priority ?? 'normal', links: [''], files: [''],
  });
  const [rows, setRows] = React.useState<Row[]>(() => [blank(), blank(), blank()]);
  const [busy, setBusy] = React.useState(false);
  const [wa, setWa] = React.useState<WaGroup[]>([]);
  const [sent, setSent] = React.useState<Set<string>>(new Set());
  const [groupLink, setGroupLink] = React.useState<string | null>(null);

  const set = (key: number, patch: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch, error: undefined } : x)));
  const filled = rows.filter((r) => r.title.trim());

  /** Accepts "drive.google.com/…" as well as full https:// links. */
  const cleanLinks = (r: Row) => cleanLinkList(r.links);
  const cleanFiles = (r: Row) => cleanLinkList(r.files);
  const badLink = (r: Row) => !cleanLinks(r).every(looksLikeUrl);
  const badFiles = (r: Row) => !cleanFiles(r).every(looksLikeUrl);

  async function submit() {
    const invalid = filled.map((r) => ({ r, e: !r.category_id ? 'Category required' : !r.assignee ? 'Assignee required' : !r.deadline ? 'Deadline required' : badFiles(r) ? 'Check the project files link — it should look like https://drive.google.com/…' : badLink(r) ? 'Check the reference link — it should look like https://www.instagram.com/…' : '' })).filter((x) => x.e);
    if (!filled.length) { toast.error('Add a title to at least one row.'); return; }
    if (invalid.length) {
      setRows((rs) => rs.map((x) => { const bad = invalid.find((i) => i.r.key === x.key); return bad ? { ...x, error: bad.e } : x; }));
      toast.error('Some rows are incomplete.');
      return;
    }
    setBusy(true);
    const res = await bulkCreateTasksAction(filled.map((r) => ({
      title: r.title, client_id: r.client_id || null, category_id: r.category_id, primary_assignee_id: r.assignee, assignee_ids: [r.assignee],
      deadline: zonedInputToIso(r.deadline, tz), priority: r.priority, status: 'assigned',
      reference_links: cleanLinks(r).map((url) => ({ url, name: linkProvider(url) })),
      project_links: cleanFiles(r).map((url) => ({ url, name: linkProvider(url) })),
    })));
    setBusy(false);
    if (!res.ok) { toast.error(res.error); return; }
    const { created, failed, tasks } = res.data!;
    if (created) toast.success(`${created} task${created > 1 ? 's' : ''} assigned`);
    // One WhatsApp message per person, listing all of their new tasks.
    const byPerson = new Map<string, { taskNumber: number; title: string; clientName: string | null; deadline: string | null; priority: TaskPriority; taskId: string; links: string[]; files: string[] }[]>();
    for (const t of tasks) {
      const r = filled[t.index];
      const list = byPerson.get(r.assignee) ?? [];
      list.push({
        taskNumber: t.task_number, title: r.title.trim(), taskId: t.id, priority: r.priority,
        clientName: lookups.clients.find((c) => c.id === r.client_id)?.name ?? null,
        deadline: zonedInputToIso(r.deadline, tz),
        links: cleanLinks(r),
        files: cleanFiles(r),
      });
      byPerson.set(r.assignee, list);
    }
    const groups: WaGroup[] = [...byPerson.entries()].map(([personId, list]) => {
      const person = lookups.people.find((p) => p.id === personId);
      return {
        personId, name: person?.full_name ?? 'Team member', count: list.length,
        link: whatsappLink(person?.phone, bulkTasksWhatsappMessage({ recipientName: person?.full_name, tz, tasks: list })),
      };
    });
    setWa(groups);
    setSent(new Set());
    const all = [...byPerson.entries()].flatMap(([personId, list]) =>
      list.map((x) => ({ ...x, assigneeName: lookups.people.find((p) => p.id === personId)?.full_name })));
    setGroupLink(all.length ? whatsappShareLink(groupTasksWhatsappMessage({ tz, tasks: all })) : null);
    if (failed.length) {
      toast.error(`${failed.length} row${failed.length > 1 ? 's' : ''} failed — see highlighted rows`);
      const failedKeys = new Map(failed.map((f) => [filled[f.index].key, f.error]));
      setRows((rs) => [...rs.filter((x) => failedKeys.has(x.key)).map((x) => ({ ...x, error: failedKeys.get(x.key) })), blank()]);
    } else {
      setRows([blank(filled[filled.length - 1]), blank(filled[filled.length - 1]), blank(filled[filled.length - 1])]);
    }
  }

  return (
    <div className="space-y-4">
    {wa.length > 0 && (
      <Card className="border-emerald-200">
        <div className="flex items-start justify-between gap-3 border-b border-emerald-100 bg-emerald-50/60 px-5 py-3">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-900"><MessageCircle className="h-4 w-4 text-emerald-600" /> Let the team know on WhatsApp</p>
            <p className="mt-0.5 text-xs text-slate-600">Post a summary to your team group (pick the group in WhatsApp), and/or message each person. Then press Send in WhatsApp.</p>
          </div>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={() => setWa([])}><X className="h-4 w-4" /></Button>
        </div>
        {groupLink && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-2.5">
            <span className="text-sm text-slate-800"><span className="font-medium">Team group</span> <span className="text-slate-500">· one summary of all {wa.reduce((n, g) => n + g.count, 0)} tasks</span></span>
            <a
              href={groupLink} target="_blank" rel="noopener noreferrer"
              onClick={() => setSent((s) => new Set(s).add('__group'))}
              className={cn('inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition',
                sent.has('__group') ? 'bg-slate-100 text-slate-600 hover:bg-slate-200' : 'bg-emerald-600 text-white hover:bg-emerald-700')}
            >
              {sent.has('__group') ? <><Check className="h-3.5 w-3.5" /> Opened — post again</> : <><Users className="h-3.5 w-3.5" /> Post to team group</>}
            </a>
          </div>
        )}
        <ul className="divide-y divide-slate-100">
          {wa.map((g) => (
            <li key={g.personId} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
              <span className="text-sm text-slate-800"><span className="font-medium">{g.name}</span> <span className="text-slate-500">· {g.count} task{g.count > 1 ? 's' : ''}</span></span>
              {g.link ? (
                <a
                  href={g.link} target="_blank" rel="noopener noreferrer"
                  onClick={() => setSent((s) => new Set(s).add(g.personId))}
                  className={cn('inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition',
                    sent.has(g.personId) ? 'bg-slate-100 text-slate-600 hover:bg-slate-200' : 'bg-emerald-600 text-white hover:bg-emerald-700')}
                >
                  {sent.has(g.personId) ? <><Check className="h-3.5 w-3.5" /> Opened — send again</> : <><MessageCircle className="h-3.5 w-3.5" /> Send on WhatsApp</>}
                </a>
              ) : (
                <span className="text-xs text-amber-700">No WhatsApp number — add it in Settings → Users &amp; teams</span>
              )}
            </li>
          ))}
        </ul>
      </Card>
    )}
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
        <p className="text-sm text-slate-600">One row per task. Empty rows are ignored. Client, category, deadline and priority carry over when you add a row. Project files = Drive folder of the photos / videos to use. Reference = example or inspiration.</p>
        <Button onClick={submit} loading={busy}><Zap className="h-4 w-4" /> Assign {filled.length || ''} task{filled.length === 1 ? '' : 's'}</Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1000px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-slate-500">
              <th className="w-8 px-3 py-2 font-medium">#</th>
              <th className="min-w-[220px] px-2 py-2 font-medium">Title *</th>
              <th className="px-2 py-2 font-medium">Client</th>
              <th className="px-2 py-2 font-medium">Category *</th>
              <th className="px-2 py-2 font-medium">Assignee *</th>
              <th className="px-2 py-2 font-medium">Deadline *</th>
              <th className="px-2 py-2 font-medium">Priority</th>
              <th className="w-20 px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <React.Fragment key={r.key}>
                <tr className={cn(r.error && 'bg-red-50/60')}>
                  <td className="px-3 py-2 text-xs text-slate-400">{i + 1}</td>
                  <td className="px-2 py-2"><Input value={r.title} onChange={(e) => set(r.key, { title: e.target.value })} placeholder="Task title" aria-label={`Row ${i + 1} title`} /></td>
                  <td className="px-2 py-2">
                    <Select value={r.client_id} onChange={(e) => set(r.key, { client_id: e.target.value })} aria-label="Client">
                      <option value="">—</option>
                      {lookups.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </Select>
                  </td>
                  <td className="px-2 py-2">
                    <Select value={r.category_id} onChange={(e) => set(r.key, { category_id: e.target.value })} aria-label="Category">
                      {lookups.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </Select>
                  </td>
                  <td className="px-2 py-2">
                    <Select value={r.assignee} onChange={(e) => set(r.key, { assignee: e.target.value })} aria-label="Assignee">
                      <option value="">Select…</option>
                      {lookups.people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                    </Select>
                  </td>
                  <td className="px-2 py-2"><Input type="datetime-local" value={r.deadline} onChange={(e) => set(r.key, { deadline: e.target.value })} aria-label="Deadline" /></td>
                  <td className="px-2 py-2">
                    <Select value={r.priority} onChange={(e) => set(r.key, { priority: e.target.value as TaskPriority })} aria-label="Priority">
                      {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_META[p].label}</option>)}
                    </Select>
                  </td>

                  <td className="px-2 py-2">
                    <div className="flex">
                      <Button variant="ghost" size="icon" title="Duplicate row" onClick={() => setRows((rs) => { const idx = rs.findIndex((x) => x.key === r.key); const copy = { ...r, key: counter.current++, error: undefined }; return [...rs.slice(0, idx + 1), copy, ...rs.slice(idx + 1)]; })}><Copy className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" title="Remove row" disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  </td>
                </tr>
                <tr className={cn('border-b border-slate-100', r.error && 'bg-red-50/60')}>
                  <td />
                  <td colSpan={7} className="px-2 pb-2.5">
                    <div className="grid gap-2 md:grid-cols-2">
                      <div>
                        <div className="mb-1 text-[11px] font-medium tracking-wide text-emerald-700 uppercase">Project files · Drive folder of photos / videos</div>
                        <LinkListInput
                          value={r.files} onChange={(files) => set(r.key, { files })}
                          placeholder="https://drive.google.com/drive/folders/…" label={`Row ${i + 1} project files link`}
                          icon={<FolderOpen className="h-4 w-4" />}
                        />
                      </div>
                      <div>
                        <div className="mb-1 text-[11px] font-medium tracking-wide text-slate-500 uppercase">Reference · example / inspiration</div>
                        <LinkListInput
                          value={r.links} onChange={(links) => set(r.key, { links })}
                          placeholder="https://www.instagram.com/p/…" label={`Row ${i + 1} reference link`}
                          icon={<Link2 className="h-4 w-4" />}
                        />
                      </div>
                    </div>
                  </td>
                </tr>
                {r.error && <tr><td /><td colSpan={7} className="px-2 pb-2 text-xs text-red-600">{r.error}</td></tr>}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-5 py-3">
        <Button variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, blank(rs[rs.length - 1])])}><Plus className="h-4 w-4" /> Add row</Button>
      </div>
    </Card>
    </div>
  );
}
