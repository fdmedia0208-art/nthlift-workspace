'use client';
import { ThemeToggle } from '@/components/theme-controls';
import { ChristmasReplay } from '@/components/christmas';
import { MaintenanceNotice } from './maintenance-notice';
import { NavigationProgress } from './navigation-progress';
import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import {
  LayoutDashboard, ListTodo, ListChecks, Zap, Building2, Users, CalendarDays, ClipboardCheck, BarChart3, Settings,
  Bell, Search, Plus, Menu, X, LogOut, UserCircle2, CheckCheck, FileText, Smartphone, MessagesSquare, Send, Gauge, HardDrive } from 'lucide-react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AppProvider, type ClientSession, type QuickAssignPrefill } from './app-context';
import { Logo } from './logo';
import { Avatar, Button, Kbd } from '@/components/ui/primitives';
import { Dialog, DialogContent, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, Popover, PopoverContent, PopoverTrigger } from '@/components/ui/overlays';
import { TaskForm } from '@/components/tasks/task-form';
import { StatusBadge } from '@/components/task-badges';
import { listNotificationsAction, markNotificationsReadAction, searchAction, signOutAction, unregisterPushAction } from '@/app/actions/misc';
import { registerServiceWorker, unsubscribeThisDevice } from '@/lib/push-client';
import { createClient } from '@/lib/supabase/client';
import type { Lookups } from '@/lib/data';
import type { Notification, PermissionKey, TaskStatus } from '@/lib/types';
import { ROLE_LABELS } from '@/lib/constants';
import { timeAgo } from '@/lib/dates';
import { cn } from '@/lib/utils';

interface NavItem { href: string; label: string; icon: React.ElementType; perms?: PermissionKey[]; badge?: number }

export function AppShell({ session, lookups, unread, reviewCount, chatUnread: initialChatUnread = 0, children }: {
  session: ClientSession; lookups: Lookups | null; unread: number; reviewCount: number; chatUnread?: number; children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [qaOpen, setQaOpen] = React.useState(false);
  const [qaPrefill, setQaPrefill] = React.useState<QuickAssignPrefill | undefined>();
  const [qaKey, setQaKey] = React.useState(0);
  const [searchOpen, setSearchOpen] = React.useState(false);

  const can = React.useCallback((p: PermissionKey) => session.permissions.includes(p), [session.permissions]);
  const canCreate = can('tasks.create') && !!lookups;

  const openQuickAssign = React.useCallback((prefill?: QuickAssignPrefill) => {
    if (!canCreate) return;
    setQaPrefill(prefill);
    setQaKey((k) => k + 1);
    setQaOpen(true);
  }, [canCreate]);

  // keyboard: C = create task, / or Ctrl+K = search
  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen(true); return; }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'c' && canCreate) { e.preventDefault(); openQuickAssign(); }
      if (e.key === '/') { e.preventDefault(); setSearchOpen(true); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canCreate, openQuickAssign]);

  React.useEffect(() => { setMobileOpen(false); }, [pathname]);
  React.useEffect(() => { registerServiceWorker().catch(() => undefined); }, []);

  const chatUnread = useChatUnread(initialChatUnread);

  const nav: NavItem[] = [
    { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/my-tasks', label: 'My Tasks', icon: ListTodo },
    { href: '/chat', label: 'Team Chat', icon: MessagesSquare, badge: chatUnread },
    { href: '/tasks', label: 'All Tasks', icon: ListChecks, perms: ['tasks.view_all', 'tasks.view_team'] },
    { href: '/assigned', label: 'Assigned Tasks', icon: Send, perms: ['tasks.create', 'tasks.assign', 'tasks.reassign'] },
    { href: '/storage', label: 'Storage', icon: HardDrive },
    { href: '/monitoring', label: 'Monitoring', icon: Gauge, perms: ['tasks.view_all', 'tasks.view_team', 'reviews.approve', 'reports.view'] },
    { href: '/quick-assign', label: 'Quick Assign', icon: Zap, perms: ['tasks.create'] },
    { href: '/clients', label: 'Clients', icon: Building2, perms: ['clients.manage', 'tasks.view_all'] },
    { href: '/team', label: 'Team', icon: Users, perms: ['team.view_workload'] },
    { href: '/calendar', label: 'Calendar', icon: CalendarDays },
    { href: '/review', label: 'Review Center', icon: ClipboardCheck, perms: ['reviews.approve'], badge: reviewCount },
    { href: '/reports', label: 'Reports', icon: BarChart3, perms: ['reports.view'] },
    { href: '/settings', label: 'Settings', icon: Settings },
  ];
  const visibleNav = nav.filter((n) => !n.perms || n.perms.some(can));

  // Live updates: refresh server data when tasks / notifications change (RLS applies to realtime).
  useRealtimeRefresh(session.userId);

  const sidebar = (
    <div
      className="flex h-full flex-col bg-navy-900 text-navy-100" style={{ backgroundColor: session.settings.primary_color || undefined }}
      onClickCapture={(e) => { if ((e.target as HTMLElement).closest('a')) setMobileOpen(false); }}
    >
      <div className="flex h-16 items-center px-5">
        <Link href="/dashboard"><Logo name={session.settings.company_name} logoUrl={session.settings.logo_url} light /></Link>
      </div>
      {canCreate && (
        <div className="px-3 pb-3">
          <button
            onClick={() => openQuickAssign()}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-white text-sm font-semibold text-navy-900 shadow-sm hover:bg-navy-50"
          >
            <Plus className="h-4 w-4" /> Create Task
            <Kbd>C</Kbd>
          </button>
        </div>
      )}
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
        {visibleNav.map((n) => {
          const active = pathname === n.href || (n.href !== '/dashboard' && pathname.startsWith(`${n.href}/`)) || (n.href === '/tasks' && pathname === '/tasks');
          const Icon = n.icon;
          return (
            <Link
              key={n.href}
              href={n.href}
              prefetch
              className={cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                active ? 'bg-white/12 text-white' : 'text-navy-200 hover:bg-white/6 hover:text-white')}
            >
              <Icon className="h-[18px] w-[18px]" />
              <span className="flex-1">{n.label}</span>
              {!!n.badge && <span className="rounded-full bg-amber-400 px-1.5 text-[11px] font-bold text-navy-950">{n.badge}</span>}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-white/10 p-3">
        <Link href="/install" className="mb-2 flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-navy-200 hover:bg-white/6 hover:text-white">
          <Smartphone className="h-[18px] w-[18px]" /> Install app on phone
        </Link>
        <div className="flex items-center gap-2.5 rounded-lg px-2 py-1.5">
          <Avatar name={session.profile.full_name} src={session.profile.avatar_url} size={32} className="ring-navy-700" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-white">{session.profile.full_name}</div>
            <div className="truncate text-xs text-navy-300">{ROLE_LABELS[session.profile.role_id] ?? session.profile.role_id}</div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <AppProvider value={{ session, lookups, can, openQuickAssign }}>
      <div className="flex min-h-dvh">
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">{sidebar}</aside>

        <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden" />
            <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 w-72 shadow-xl lg:hidden">
              <DialogPrimitive.Title className="sr-only">Navigation</DialogPrimitive.Title>
              <DialogPrimitive.Description className="sr-only">Main menu</DialogPrimitive.Description>
              {sidebar}
              <DialogPrimitive.Close className="absolute top-4 right-3 rounded-md p-1 text-navy-200 hover:bg-white/10" aria-label="Close menu"><X className="h-5 w-5" /></DialogPrimitive.Close>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>

        <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
          <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-border bg-white/90 px-4 backdrop-blur sm:px-6">
            <button className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </button>
            <button
              onClick={() => setSearchOpen(true)}
              className="flex h-9 w-full max-w-md items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-500 hover:bg-white"
            >
              <Search className="h-4 w-4" />
              <span className="flex-1 truncate text-left">Search tasks, clients, people…</span>
              <span className="hidden sm:inline"><Kbd>Ctrl K</Kbd></span>
            </button>
            <div className="ml-auto flex items-center gap-2">
              {canCreate && (
                <Button onClick={() => openQuickAssign()} className="hidden sm:inline-flex">
                  <Plus className="h-4 w-4" /> Create Task
                </Button>
              )}
              {canCreate && (
                <Button size="icon" onClick={() => openQuickAssign()} className="sm:hidden" aria-label="Create task">
                  <Plus className="h-5 w-5" />
                </Button>
              )}
              <ChristmasReplay />
              <ThemeToggle />
              <NotificationBell initialUnread={unread} />
              <DropdownMenu>
                <DropdownMenuTrigger className="rounded-full" aria-label="Account menu">
                  <Avatar name={session.profile.full_name} src={session.profile.avatar_url} size={34} />
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuLabel>
                    <div className="text-sm font-semibold text-slate-900">{session.profile.full_name}</div>
                    <div className="truncate text-xs font-normal">{session.profile.email}</div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => router.push('/settings/profile')}><UserCircle2 className="h-4 w-4" /> Profile & notifications</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => router.push('/notifications')}><Bell className="h-4 w-4" /> All notifications</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => router.push('/install')}><Smartphone className="h-4 w-4" /> Install app on phone</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem danger onSelect={async () => { try { const ep = await unsubscribeThisDevice(); if (ep) await unregisterPushAction(ep); } catch { /* ignore */ } await signOutAction(); }}><LogOut className="h-4 w-4" /> Sign out</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>
          <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6">{children}</main>
          <MaintenanceNotice />
          <React.Suspense fallback={null}><NavigationProgress /></React.Suspense>
        </div>
      </div>

      {canCreate && lookups && (
        <Dialog open={qaOpen} onOpenChange={setQaOpen}>
          <DialogContent title={qaPrefill?.duplicated_from ? 'Duplicate task' : 'Create task'} description="Only title, category, assignee and deadline are required." size="lg">
            <TaskForm
              key={qaKey}
              lookups={lookups}
              tz={session.tz}
              canAssign={can('tasks.assign')}
              maxUploadMb={session.settings.max_upload_mb}
              prefill={qaPrefill}
              onDone={() => setQaOpen(false)}
            />
          </DialogContent>
        </Dialog>
      )}

      <SearchPalette open={searchOpen} onOpenChange={setSearchOpen} />
    </AppProvider>
  );
}

/* ------------------------------------------------------------------ realtime */
function useRealtimeRefresh(userId: string) {
  const router = useRouter();
  React.useEffect(() => {
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stale = false;
    const refresh = () => {
      if (document.visibilityState !== 'visible') { stale = true; return; }
      clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 1200);
    };
    const onVisible = () => { if (document.visibilityState === 'visible' && stale) { stale = false; refresh(); } };
    document.addEventListener('visibilitychange', onVisible);
    const channel = supabase
      .channel(`workspace-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, refresh)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (p: { new: Record<string, unknown> }) => {
        if ((p.new as { author_id?: string }).author_id !== userId) window.dispatchEvent(new CustomEvent('nthlift:chat'));
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${userId}` }, () => {
        window.dispatchEvent(new CustomEvent('nthlift:notification'));
        refresh();
      })
      .subscribe();
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); supabase.removeChannel(channel); };
  }, [userId, router]);
}

/* ------------------------------------------------------------------ chat badge */
function useChatUnread(initial: number) {
  const [count, setCount] = React.useState(initial);
  React.useEffect(() => setCount(initial), [initial]);
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refetch = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const { data } = await createClient().rpc('chat_unread_count');
        if (typeof data === 'number') setCount(data);
      }, 700);
    };
    window.addEventListener('nthlift:chat', refetch);
    window.addEventListener('nthlift:chat-read', refetch);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('nthlift:chat', refetch);
      window.removeEventListener('nthlift:chat-read', refetch);
    };
  }, []);
  return count;
}

/* ------------------------------------------------------------------ notifications */
function NotificationBell({ initialUnread }: { initialUnread: number }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [items, setItems] = React.useState<Notification[]>([]);
  const [unread, setUnread] = React.useState(initialUnread);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => setUnread(initialUnread), [initialUnread]);

  const load = React.useCallback(async () => {
    setLoading(true);
    const r = await listNotificationsAction(15);
    setItems(r.items as Notification[]);
    setUnread(r.unread);
    setLoading(false);
  }, []);

  React.useEffect(() => {
    const on = () => { setUnread((u) => u + 1); if (open) load(); };
    window.addEventListener('nthlift:notification', on);
    return () => window.removeEventListener('nthlift:notification', on);
  }, [open, load]);

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) load(); }}>
      <PopoverTrigger className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}>
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[360px] max-w-[calc(100vw-1rem)] p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <span className="text-sm font-semibold">Notifications</span>
          {unread > 0 && (
            <button className="inline-flex items-center gap-1 text-xs font-medium text-navy-700 hover:underline"
              onClick={async () => { await markNotificationsReadAction(); setUnread(0); setItems((i) => i.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() }))); }}>
              <CheckCheck className="h-3.5 w-3.5" /> Mark all read
            </button>
          )}
        </div>
        <div className="max-h-[420px] overflow-y-auto scroll-thin">
          {loading && items.length === 0 && <div className="px-4 py-8 text-center text-sm text-slate-500">Loading…</div>}
          {!loading && items.length === 0 && <div className="px-4 py-8 text-center text-sm text-slate-500">You’re all caught up.</div>}
          {items.map((n) => (
            <button
              key={n.id}
              onClick={async () => {
                if (!n.read_at) { markNotificationsReadAction([n.id]); setUnread((u) => Math.max(0, u - 1)); }
                setOpen(false);
                if (n.link) router.push(n.link);
              }}
              className={cn('flex w-full gap-3 border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50', !n.read_at && 'bg-navy-50/50')}
            >
              <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.read_at ? 'bg-transparent' : 'bg-navy-600')} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-slate-900">{n.title}</span>
                {n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-slate-600">{n.body}</span>}
                <span className="mt-1 block text-[11px] text-slate-400">{timeAgo(n.created_at)}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="border-t border-border p-2">
          <Link href="/notifications" onClick={() => setOpen(false)} className="block rounded-lg py-1.5 text-center text-xs font-medium text-navy-700 hover:bg-navy-50">View all</Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/* ------------------------------------------------------------------ search */
type SearchResult = Awaited<ReturnType<typeof searchAction>>;

function SearchPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [term, setTerm] = React.useState('');
  const [res, setRes] = React.useState<SearchResult>({ tasks: [], clients: [], people: [] });
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (term.trim().length < 2) { setRes({ tasks: [], clients: [], people: [] }); return; }
    setLoading(true);
    const t = setTimeout(async () => { setRes(await searchAction(term)); setLoading(false); }, 200);
    return () => clearTimeout(t);
  }, [term]);

  const go = (href: string) => { onOpenChange(false); setTerm(''); router.push(href); };
  const itemCls = 'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-700 data-[selected=true]:bg-navy-50';
  const groupCls = '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-slate-400 [&_[cmdk-group-heading]]:uppercase';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Search" size="md" hideClose className="sm:top-[12vh]">
        <Command shouldFilter={false} className="flex min-h-0 flex-col">
          <div className="flex items-center gap-2 border-b border-border px-4">
            <Search className="h-4 w-4 text-slate-400" />
            <Command.Input value={term} onValueChange={setTerm} autoFocus placeholder="Search by task title or #number, client, person…" className="h-12 flex-1 text-sm outline-none" />
          </div>
          <Command.List className="max-h-[50vh] overflow-y-auto p-2 scroll-thin">
            {term.trim().length < 2 && <div className="px-3 py-6 text-center text-sm text-slate-500">Type at least 2 characters.</div>}
            {term.trim().length >= 2 && !loading && !res.tasks.length && !res.clients.length && !res.people.length && (
              <div className="px-3 py-6 text-center text-sm text-slate-500">No matches.</div>
            )}
            {res.tasks.length > 0 && (
              <Command.Group heading="Tasks" className={groupCls}>
                {res.tasks.map((t: { id: string; task_number: number; title: string; status: TaskStatus }) => (
                  <Command.Item key={t.id} value={`task-${t.id}`} onSelect={() => go(`/tasks/${t.id}`)} className={itemCls}>
                    <FileText className="h-4 w-4 text-slate-400" />
                    <span className="text-xs text-slate-400">#{t.task_number}</span>
                    <span className="min-w-0 flex-1 truncate">{t.title}</span>
                    <StatusBadge status={t.status} />
                  </Command.Item>
                ))}
              </Command.Group>
            )}
            {res.clients.length > 0 && (
              <Command.Group heading="Clients" className={groupCls}>
                {res.clients.map((c: { id: string; name: string }) => (
                  <Command.Item key={c.id} value={`client-${c.id}`} onSelect={() => go(`/clients/${c.id}`)} className={itemCls}>
                    <Building2 className="h-4 w-4 text-slate-400" /> {c.name}
                  </Command.Item>
                ))}
              </Command.Group>
            )}
            {res.people.length > 0 && (
              <Command.Group heading="People" className={groupCls}>
                {res.people.map((p: { id: string; full_name: string; job_title: string | null; avatar_url: string | null }) => (
                  <Command.Item key={p.id} value={`person-${p.id}`} onSelect={() => go(`/tasks?assignee=${p.id}`)} className={itemCls}>
                    <Avatar name={p.full_name} src={p.avatar_url} size={22} className="ring-0" />
                    <span className="flex-1">{p.full_name}</span>
                    <span className="text-xs text-slate-400">{p.job_title}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
