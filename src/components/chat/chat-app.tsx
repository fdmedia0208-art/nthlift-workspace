'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowDown, ArrowLeft, Archive, BellOff, Bell, ChevronDown, FileText, Hash, Image as ImageIcon, Loader2, Lock,
  LogOut, MessageSquarePlus, MessagesSquare, MoreHorizontal, Paperclip, Pencil, Plus, Search, SendHorizontal,
  Trash2, UserPlus, Users, X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Avatar, Button, Checkbox, Field, Input, Textarea } from '@/components/ui/primitives';
import {
  Combobox, ConfirmDialog, Dialog, DialogBody, DialogContent, DialogFooter, DropdownMenu, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, MultiCombobox,
} from '@/components/ui/overlays';
import { fmt } from '@/lib/dates';
import { cn, formatBytes, sanitizeFileName } from '@/lib/utils';
import { MicButton, RecordingBar, VoiceBubble, useVoiceRecorder, type RecordedVoice } from '@/components/tasks/voice-note';
import {
  CHAT_MAX_FILE_MB, CHAT_PAGE_SIZE, channelTitle, firstName, tokenize,
  type ChatAttachment, type ChatMessage, type ChatOverviewRow, type ChatPerson,
} from '@/lib/chat';

interface Props {
  me: string;
  tz: string;
  canModerate: boolean;
  maxUploadMb: number;
  overview: ChatOverviewRow[];
  people: ChatPerson[];
  channelId: string | null;
  initialMessages: ChatMessage[];
  notFound: boolean;
}

const rpcError = (e: { message?: string } | null) => e?.message?.replace(/^.*?: /, '') || 'Something went wrong';
const signalRead = () => window.dispatchEvent(new CustomEvent('nthlift:chat-read'));

export function ChatApp(props: Props) {
  const { me, people: peopleList, channelId } = props;
  const router = useRouter();
  const supabase = createClient();
  const [overview, setOverview] = React.useState(props.overview);
  React.useEffect(() => setOverview(props.overview), [props.overview]);

  const people = React.useMemo(() => new Map(peopleList.map((p) => [p.id, p])), [peopleList]);
  const active = overview.find((c) => c.channel_id === channelId) ?? null;

  const refreshOverview = React.useCallback(async () => {
    const { data } = await supabase.rpc('chat_overview');
    if (data) setOverview(data as ChatOverviewRow[]);
  }, [supabase]);

  // Keep the list (unread counts, new conversations) live.
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { clearTimeout(timer); timer = setTimeout(refreshOverview, 400); };
    const ch = supabase
      .channel(`chat-list-${me}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_members', filter: `profile_id=eq.${me}` }, soon)
      .subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(ch); };
  }, [supabase, me, refreshOverview]);

  React.useEffect(() => {
    if (props.notFound) toast.error('That conversation isn’t available — it may be private or archived.');
  }, [props.notFound]);

  const markLocalRead = React.useCallback((id: string) => {
    setOverview((o) => o.map((c) => (c.channel_id === id ? { ...c, unread: 0 } : c)));
  }, []);

  return (
    <div className="-mx-4 -my-6 flex h-[calc(100dvh-4rem)] overflow-hidden bg-white sm:-mx-6">
      <aside className={cn('w-full shrink-0 flex-col border-r border-border bg-slate-50/60 md:flex md:w-72 lg:w-80', active ? 'hidden' : 'flex')}>
        <ChannelList {...props} overview={overview} people={people} onChanged={refreshOverview} />
      </aside>
      <section className={cn('min-w-0 flex-1 flex-col', active ? 'flex' : 'hidden md:flex')}>
        {active ? (
          <Conversation
            key={active.channel_id}
            {...props}
            channel={active}
            people={people}
            onRead={() => markLocalRead(active.channel_id)}
            onChanged={refreshOverview}
            onLeft={() => { refreshOverview(); router.push('/chat'); }}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-navy-50 text-navy-700"><MessagesSquare className="h-7 w-7" /></div>
            <h2 className="text-lg font-semibold text-slate-900">Team Chat</h2>
            <p className="max-w-sm text-sm text-slate-500">Talk with the team in channels like #general, or send someone a direct message. Pick a conversation on the left to start.</p>
          </div>
        )}
      </section>
    </div>
  );
}

/* ================================================================== list */
function ChannelList({ me, overview, people, channelId, onChanged }: Omit<Props, 'people'> & {
  people: Map<string, ChatPerson>; onChanged: () => void;
}) {
  const router = useRouter();
  const supabase = createClient();
  const [q, setQ] = React.useState('');
  const [newChannel, setNewChannel] = React.useState(false);
  const [newDm, setNewDm] = React.useState(false);
  const [browseOpen, setBrowseOpen] = React.useState(false);

  const match = (c: ChatOverviewRow) => !q.trim() || channelTitle(c, people).toLowerCase().includes(q.trim().toLowerCase());
  const channels = overview.filter((c) => c.kind === 'channel' && c.is_member && match(c));
  const dms = overview.filter((c) => c.kind === 'dm' && match(c));
  const browse = overview.filter((c) => c.kind === 'channel' && !c.is_member && match(c));

  async function join(id: string) {
    const { error } = await supabase.rpc('chat_join', { p_channel: id });
    if (error) { toast.error(rpcError(error)); return; }
    onChanged();
    router.push(`/chat/${id}`);
  }

  return (
    <>
      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
        <h1 className="text-base font-semibold text-slate-900">Team Chat</h1>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" aria-label="New conversation"><Plus className="h-4 w-4" /> New</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onSelect={() => setNewDm(true)}><MessageSquarePlus className="h-4 w-4" /> Direct message</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setNewChannel(true)}><Hash className="h-4 w-4" /> New channel</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="px-4 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a conversation" className="h-8 bg-white pl-8 text-sm" />
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-2 pb-4 scroll-thin">
        <ListHeading>Channels</ListHeading>
        {channels.map((c) => <ListItem key={c.channel_id} c={c} me={me} people={people} active={c.channel_id === channelId} />)}
        {channels.length === 0 && <p className="px-3 py-1 text-xs text-slate-400">No channels match</p>}

        <ListHeading className="mt-3">Direct messages</ListHeading>
        {dms.map((c) => <ListItem key={c.channel_id} c={c} me={me} people={people} active={c.channel_id === channelId} />)}
        <button onClick={() => setNewDm(true)} className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-800">
          <Plus className="h-4 w-4" /> Message someone
        </button>

        {browse.length > 0 && (
          <>
            <button onClick={() => setBrowseOpen((o) => !o)} className="mt-3 flex w-full items-center gap-1 px-3 py-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase hover:text-slate-600">
              <ChevronDown className={cn('h-3.5 w-3.5 transition', !browseOpen && '-rotate-90')} /> Other channels ({browse.length})
            </button>
            {browseOpen && browse.map((c) => (
              <div key={c.channel_id} className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-slate-600">
                <Hash className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => join(c.channel_id)}>Join</Button>
              </div>
            ))}
          </>
        )}
      </nav>

      <NewChannelDialog open={newChannel} onOpenChange={setNewChannel} me={me} people={people} onCreated={(id) => { onChanged(); router.push(`/chat/${id}`); }} />
      <NewDmDialog open={newDm} onOpenChange={setNewDm} me={me} people={people} onOpened={(id) => { onChanged(); router.push(`/chat/${id}`); }} />
    </>
  );
}

function ListHeading({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('px-3 py-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase', className)}>{children}</div>;
}

function ListItem({ c, me, people, active }: { c: ChatOverviewRow; me: string; people: Map<string, ChatPerson>; active: boolean }) {
  const other = c.kind === 'dm' ? people.get(c.dm_other_id ?? '') : undefined;
  const unread = c.unread > 0;
  const preview = c.last_body
    ? `${c.last_author_id === me ? 'You: ' : c.kind === 'channel' && c.last_author_id ? `${firstName(people.get(c.last_author_id)?.full_name)}: ` : ''}${c.last_body}`
    : null;
  return (
    <Link
      href={`/chat/${c.channel_id}`}
      className={cn('flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors',
        active ? 'bg-navy-900 text-white' : unread ? 'font-semibold text-slate-900 hover:bg-slate-100' : 'text-slate-700 hover:bg-slate-100')}
    >
      {c.kind === 'dm'
        ? <Avatar name={other?.full_name ?? '?'} src={other?.avatar_url} size={28} className="ring-0" />
        : <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-md', active ? 'bg-white/15' : 'bg-slate-200/70 text-slate-600')}>
            {c.is_private ? <Lock className="h-3.5 w-3.5" /> : <Hash className="h-4 w-4" />}
          </span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{c.kind === 'dm' ? (other?.full_name ?? 'Former member') : c.name}</span>
        {preview && <span className={cn('block truncate text-xs font-normal', active ? 'text-navy-200' : 'text-slate-500')}>{preview}</span>}
      </span>
      {c.muted && <BellOff className={cn('h-3.5 w-3.5 shrink-0', active ? 'text-navy-200' : 'text-slate-400')} />}
      {unread && !active && (
        <span className={cn('min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold', c.muted ? 'bg-slate-300 text-slate-700' : 'bg-navy-900 text-white')}>
          {c.unread > 99 ? '99+' : c.unread}
        </span>
      )}
    </Link>
  );
}

/* ================================================================== conversation */
function Conversation({ me, tz, canModerate, maxUploadMb, channel, people, initialMessages, onRead, onChanged, onLeft }: Omit<Props, 'people'> & {
  channel: ChatOverviewRow; people: Map<string, ChatPerson>; onRead: () => void; onChanged: () => void; onLeft: () => void;
}) {
  const supabase = createClient();
  const [messages, setMessages] = React.useState<ChatMessage[]>(initialMessages);
  const [hasMore, setHasMore] = React.useState(initialMessages.length >= CHAT_PAGE_SIZE);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [members, setMembers] = React.useState<{ profile_id: string; is_admin: boolean }[]>([]);
  const [showNewPill, setShowNewPill] = React.useState(false);
  const [editing, setEditing] = React.useState<string | null>(null);
  const [deleting, setDeleting] = React.useState<ChatMessage | null>(null);
  const [membersOpen, setMembersOpen] = React.useState(false);
  const [editOpen, setEditOpen] = React.useState(false);
  const [leaveOpen, setLeaveOpen] = React.useState(false);
  const [archiveOpen, setArchiveOpen] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const composerRef = React.useRef<ComposerHandle>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const firstUnreadIdx = React.useRef(channel.unread > 0 ? Math.max(0, initialMessages.length - channel.unread) : -1);
  const firstUnreadId = firstUnreadIdx.current >= 0 ? initialMessages[firstUnreadIdx.current]?.id : undefined;

  const other = channel.kind === 'dm' ? people.get(channel.dm_other_id ?? '') : undefined;
  const title = channelTitle(channel, people);
  const canManage = channel.kind === 'channel' && (channel.is_admin || canModerate);

  const nearBottom = () => {
    const el = scrollRef.current;
    return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };
  const scrollToBottom = (smooth = false) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    setShowNewPill(false);
  };

  // Open: jump to the first unread message (or the bottom).
  React.useLayoutEffect(() => {
    const target = firstUnreadId && document.getElementById(`msg-${firstUnreadId}`);
    if (target && scrollRef.current) scrollRef.current.scrollTop = Math.max(0, target.offsetTop - 80);
    else scrollToBottom();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Read receipts + "I'm looking at this chat" heartbeat (pauses phone alerts for this chat).
  const markRead = React.useCallback(async () => {
    if (!channel.is_member || document.visibilityState !== 'visible') return;
    await supabase.rpc('chat_mark_read', { p_channel: channel.channel_id });
    onRead();
    signalRead();
  }, [supabase, channel.channel_id, channel.is_member, onRead]);

  React.useEffect(() => {
    if (!channel.is_member) return;
    markRead();
    const beat = setInterval(markRead, 20000);
    const onVis = () => {
      if (document.visibilityState === 'visible') markRead();
      else supabase.rpc('chat_stop_viewing', { p_channel: channel.channel_id });
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(beat);
      document.removeEventListener('visibilitychange', onVis);
      supabase.rpc('chat_stop_viewing', { p_channel: channel.channel_id });
    };
  }, [supabase, channel.channel_id, channel.is_member, markRead]);

  // Live messages for this conversation.
  React.useEffect(() => {
    if (!channel.is_member) return;
    const ch = supabase
      .channel(`chat-${channel.channel_id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `channel_id=eq.${channel.channel_id}` }, (p: { new: Record<string, unknown> }) => {
        const msg = p.new as unknown as ChatMessage;
        const stick = nearBottom();
        setMessages((m) => (m.some((x) => x.id === msg.id) ? m : [...m, msg]));
        if (msg.author_id !== me) {
          markRead();
          if (stick) requestAnimationFrame(() => scrollToBottom(true));
          else setShowNewPill(true);
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_messages', filter: `channel_id=eq.${channel.channel_id}` }, (p: { new: Record<string, unknown> }) => {
        const msg = p.new as unknown as ChatMessage;
        setMessages((m) => m.map((x) => (x.id === msg.id ? msg : x)));
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [supabase, channel.channel_id, channel.is_member, me, markRead]);

  const loadMembers = React.useCallback(async () => {
    const { data } = await supabase.from('chat_members').select('profile_id, is_admin').eq('channel_id', channel.channel_id);
    setMembers((data ?? []) as { profile_id: string; is_admin: boolean }[]);
  }, [supabase, channel.channel_id]);
  React.useEffect(() => { if (channel.is_member) loadMembers(); }, [channel.is_member, loadMembers]);

  async function loadEarlier() {
    const oldest = messages[0];
    if (!oldest) return;
    setLoadingMore(true);
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    const { data } = await supabase.from('chat_messages').select('*').eq('channel_id', channel.channel_id)
      .lt('created_at', oldest.created_at).order('created_at', { ascending: false }).limit(CHAT_PAGE_SIZE);
    const older = ((data ?? []) as ChatMessage[]).reverse();
    setMessages((m) => [...older, ...m]);
    setHasMore(older.length >= CHAT_PAGE_SIZE);
    setLoadingMore(false);
    requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - prevHeight; });
  }

  async function join() {
    const { error } = await supabase.rpc('chat_join', { p_channel: channel.channel_id });
    if (error) { toast.error(rpcError(error)); return; }
    onChanged();
    window.location.reload();
  }

  async function toggleMute() {
    const { error } = await supabase.rpc('chat_set_muted', { p_channel: channel.channel_id, p_muted: !channel.muted });
    if (error) { toast.error(rpcError(error)); return; }
    toast.success(channel.muted ? 'Alerts turned back on' : 'Muted — you’ll only be alerted when someone @mentions you');
    onChanged();
  }

  async function leave() {
    const { error } = await supabase.rpc('chat_leave', { p_channel: channel.channel_id });
    if (error) { toast.error(rpcError(error)); return; }
    toast.success(`You left ${title}`);
    onLeft();
  }

  async function archive() {
    const { error } = await supabase.rpc('chat_archive_channel', { p_channel: channel.channel_id });
    if (error) { toast.error(rpcError(error)); return; }
    toast.success(`${title} archived`);
    onLeft();
  }

  async function removeMessage(m: ChatMessage) {
    const { error } = await supabase.rpc('chat_delete_message', { p_message: m.id });
    if (error) { toast.error(rpcError(error)); return; }
    setMessages((list) => list.map((x) => (x.id === m.id ? { ...x, deleted_at: new Date().toISOString(), body: '', attachments: [] } : x)));
    setDeleting(null);
  }

  const memberPeople = members.map((m) => people.get(m.profile_id)).filter(Boolean) as ChatPerson[];

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onDragOver={(e) => { if (channel.is_member && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); composerRef.current?.addFiles(Array.from(e.dataTransfer.files)); }}
    >
      {/* header */}
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3 sm:px-4">
        <Link href="/chat" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 md:hidden" aria-label="Back to conversations"><ArrowLeft className="h-5 w-5" /></Link>
        {channel.kind === 'dm'
          ? <Avatar name={other?.full_name ?? '?'} src={other?.avatar_url} size={32} className="ring-0" />
          : <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600">{channel.is_private ? <Lock className="h-4 w-4" /> : <Hash className="h-4 w-4" />}</span>}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 truncate text-sm font-semibold text-slate-900">
            {channel.kind === 'dm' ? title : channel.name}
            {channel.muted && <BellOff className="h-3.5 w-3.5 text-slate-400" />}
          </div>
          <div className="truncate text-xs text-slate-500">
            {channel.kind === 'dm' ? (other?.job_title || 'Direct message') : (channel.description || `${channel.member_count} member${channel.member_count === 1 ? '' : 's'}`)}
          </div>
        </div>
        {channel.kind === 'channel' && channel.is_member && (
          <Button variant="ghost" size="sm" onClick={() => setMembersOpen(true)} aria-label="Members"><Users className="h-4 w-4" /> <span className="hidden sm:inline">{channel.member_count}</span></Button>
        )}
        {channel.is_member && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Conversation options"><MoreHorizontal className="h-5 w-5" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={toggleMute}>{channel.muted ? <><Bell className="h-4 w-4" /> Unmute alerts</> : <><BellOff className="h-4 w-4" /> Mute alerts</>}</DropdownMenuItem>
              {channel.kind === 'channel' && <DropdownMenuItem onSelect={() => setMembersOpen(true)}><UserPlus className="h-4 w-4" /> Members & add people</DropdownMenuItem>}
              {canManage && <DropdownMenuItem onSelect={() => setEditOpen(true)}><Pencil className="h-4 w-4" /> Rename / edit</DropdownMenuItem>}
              {channel.kind === 'channel' && !channel.is_default && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setLeaveOpen(true)}><LogOut className="h-4 w-4" /> Leave channel</DropdownMenuItem>
                  {canManage && <DropdownMenuItem danger onSelect={() => setArchiveOpen(true)}><Archive className="h-4 w-4" /> Archive channel</DropdownMenuItem>}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>

      {!channel.is_member ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <Hash className="h-8 w-8 text-slate-300" />
          <p className="text-sm text-slate-600">{channel.description || `Join #${channel.name} to read and send messages.`}</p>
          <Button onClick={join}>Join #{channel.name}</Button>
        </div>
      ) : (
        <>
          <div ref={scrollRef} onScroll={() => { if (nearBottom()) setShowNewPill(false); }} className="flex-1 overflow-y-auto px-3 py-4 scroll-thin sm:px-5">
            {hasMore ? (
              <div className="mb-3 flex justify-center">
                <Button variant="outline" size="sm" onClick={loadEarlier} loading={loadingMore}>Load earlier messages</Button>
              </div>
            ) : (
              <ConversationStart channel={channel} title={title} other={other} />
            )}
            <MessageList
              messages={messages} me={me} tz={tz} people={people} firstUnreadId={firstUnreadId}
              canModerate={canModerate} editing={editing} setEditing={setEditing} onDelete={setDeleting}
              onEdited={(id, body) => setMessages((list) => list.map((x) => (x.id === id ? { ...x, body, edited_at: new Date().toISOString() } : x)))}
            />
          </div>
          {showNewPill && (
            <button onClick={() => scrollToBottom(true)} className="absolute bottom-28 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-navy-900 px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
              <ArrowDown className="h-3.5 w-3.5" /> New messages
            </button>
          )}
          <Composer
            ref={composerRef}
            channel={channel}
            title={title}
            me={me}
            members={memberPeople.length ? memberPeople : [...people.values()]}
            maxMb={Math.min(maxUploadMb || CHAT_MAX_FILE_MB, CHAT_MAX_FILE_MB)}
            onSent={(msg) => {
              setMessages((m) => (m.some((x) => x.id === msg.id) ? m : [...m, msg]));
              requestAnimationFrame(() => scrollToBottom(true));
              onChanged();
            }}
          />
        </>
      )}

      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center border-2 border-dashed border-navy-400 bg-navy-50/80 text-sm font-semibold text-navy-800">
          Drop files to share in {title}
        </div>
      )}

      {channel.kind === 'channel' && (
        <MembersDialog
          open={membersOpen} onOpenChange={setMembersOpen} channel={channel} me={me} people={people}
          members={members} canManage={canManage} onChanged={() => { loadMembers(); onChanged(); }}
        />
      )}
      {canManage && <EditChannelDialog open={editOpen} onOpenChange={setEditOpen} channel={channel} onSaved={onChanged} />}
      <ConfirmDialog open={leaveOpen} onOpenChange={setLeaveOpen} title={`Leave ${title}?`} description={channel.is_private ? 'It’s private — someone will need to add you back.' : 'You can join again any time.'} confirmLabel="Leave" onConfirm={leave} />
      <ConfirmDialog open={archiveOpen} onOpenChange={setArchiveOpen} title={`Archive ${title}?`} description="It disappears for everyone. Messages are kept but no one can post." confirmLabel="Archive" danger onConfirm={archive} />
      <ConfirmDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} title="Delete this message?" description="It will show as “Message deleted” for everyone." confirmLabel="Delete" danger onConfirm={() => deleting && removeMessage(deleting)} />
    </div>
  );
}

function ConversationStart({ channel, title, other }: { channel: ChatOverviewRow; title: string; other?: ChatPerson }) {
  return (
    <div className="mb-6 px-1 pt-4">
      {channel.kind === 'dm' ? (
        <>
          <Avatar name={other?.full_name ?? '?'} src={other?.avatar_url} size={56} className="ring-0" />
          <h3 className="mt-3 text-lg font-semibold text-slate-900">{title}</h3>
          <p className="text-sm text-slate-500">This is the start of your direct messages with {firstName(other?.full_name)}.</p>
        </>
      ) : (
        <>
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><Hash className="h-6 w-6" /></span>
          <h3 className="mt-3 text-lg font-semibold text-slate-900">Welcome to #{channel.name}</h3>
          <p className="text-sm text-slate-500">{channel.description || 'This is the very beginning of the channel.'}</p>
        </>
      )}
    </div>
  );
}

/* ================================================================== messages */
function MessageList({ messages, me, tz, people, firstUnreadId, canModerate, editing, setEditing, onDelete, onEdited }: {
  messages: ChatMessage[]; me: string; tz: string; people: Map<string, ChatPerson>; firstUnreadId?: string;
  canModerate: boolean; editing: string | null; setEditing: (id: string | null) => void;
  onDelete: (m: ChatMessage) => void; onEdited: (id: string, body: string) => void;
}) {
  const today = fmt(new Date(), tz, 'yyyy-MM-dd');
  const yesterday = fmt(new Date(Date.now() - 86400e3), tz, 'yyyy-MM-dd');
  const mentionNames = React.useMemo(() => new Set([...people.values()].map((p) => firstName(p.full_name).toLowerCase())), [people]);
  const myFirst = firstName(people.get(me)?.full_name).toLowerCase();

  return (
    <div>
      {messages.map((m, i) => {
        const prev = messages[i - 1];
        const day = fmt(m.created_at, tz, 'yyyy-MM-dd');
        const newDay = !prev || fmt(prev.created_at, tz, 'yyyy-MM-dd') !== day;
        const grouped = !newDay && prev && prev.author_id === m.author_id && !prev.deleted_at && m.id !== firstUnreadId
          && new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60e3;
        const author = people.get(m.author_id ?? '');
        const mine = m.author_id === me;
        const mentionsMe = m.mentions?.includes(me);
        return (
          <React.Fragment key={m.id}>
            {newDay && (
              <div className="my-4 flex items-center gap-3 text-xs font-medium text-slate-500">
                <span className="h-px flex-1 bg-slate-200" />
                {day === today ? 'Today' : day === yesterday ? 'Yesterday' : fmt(m.created_at, tz, 'EEEE, dd MMM')}
                <span className="h-px flex-1 bg-slate-200" />
              </div>
            )}
            {m.id === firstUnreadId && (
              <div className="my-2 flex items-center gap-3 text-[11px] font-semibold tracking-wide text-red-500 uppercase">
                <span className="h-px flex-1 bg-red-300" /> New <span className="h-px w-6 bg-red-300" />
              </div>
            )}
            <div
              id={`msg-${m.id}`}
              className={cn('group relative flex gap-3 rounded-lg px-2 py-0.5 hover:bg-slate-50', !grouped && 'mt-2.5 pt-1.5', mentionsMe && 'bg-amber-50/70 hover:bg-amber-50')}
            >
              <div className="w-9 shrink-0">
                {!grouped
                  ? <Avatar name={author?.full_name ?? 'Former member'} src={author?.avatar_url} size={36} className="ring-0" />
                  : <span className="hidden pt-1 text-[10px] text-slate-400 group-hover:block">{fmt(m.created_at, tz, 'HH:mm')}</span>}
              </div>
              <div className="min-w-0 flex-1">
                {!grouped && (
                  <div className="flex items-baseline gap-2">
                    <span className="text-sm font-semibold text-slate-900">{author?.full_name ?? 'Former member'}</span>
                    <span className="text-xs text-slate-400">{fmt(m.created_at, tz, 'HH:mm')}</span>
                  </div>
                )}
                {m.deleted_at ? (
                  <p className="text-sm text-slate-400 italic">Message deleted</p>
                ) : editing === m.id ? (
                  <EditBox message={m} onCancel={() => setEditing(null)} onSaved={(body) => { onEdited(m.id, body); setEditing(null); }} />
                ) : (
                  <>
                    {m.body && (
                      <p className="text-[15px] leading-relaxed break-words whitespace-pre-wrap text-slate-800 sm:text-sm">
                        <MessageBody body={m.body} names={mentionNames} myFirst={myFirst} />
                        {m.edited_at && <span className="ml-1 text-[11px] text-slate-400">(edited)</span>}
                      </p>
                    )}
                    {m.attachments?.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        {m.attachments.map((a) => <AttachmentView key={a.storage_path} a={a} />)}
                      </div>
                    )}
                  </>
                )}
              </div>
              {!m.deleted_at && editing !== m.id && (mine || canModerate) && (
                <div className="absolute -top-3 right-2 hidden items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm group-hover:flex group-focus-within:flex">
                  {mine && m.body && (
                    <button onClick={() => setEditing(m.id)} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800" aria-label="Edit message"><Pencil className="h-3.5 w-3.5" /></button>
                  )}
                  <button onClick={() => onDelete(m)} className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600" aria-label="Delete message"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              )}
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
}

function MessageBody({ body, names, myFirst }: { body: string; names: Set<string>; myFirst: string }) {
  return (
    <>
      {tokenize(body).map((t, i) => {
        if (t.t === 'link') {
          return <a key={i} href={t.v} target="_blank" rel="noopener noreferrer" className="break-all text-blue-700 underline underline-offset-2 hover:text-blue-900">{t.v}</a>;
        }
        if (t.t === 'mention') {
          const n = t.v.slice(1).toLowerCase();
          if (names.has(n)) {
            return <span key={i} className={cn('rounded px-0.5 font-medium', n === myFirst ? 'bg-amber-200/80 text-amber-950' : 'bg-blue-50 text-blue-800')}>{t.v}</span>;
          }
        }
        return <React.Fragment key={i}>{t.v}</React.Fragment>;
      })}
    </>
  );
}

function EditBox({ message, onCancel, onSaved }: { message: ChatMessage; onCancel: () => void; onSaved: (body: string) => void }) {
  const supabase = createClient();
  const [value, setValue] = React.useState(message.body);
  const [busy, setBusy] = React.useState(false);
  async function save() {
    if (!value.trim() && !message.attachments.length) return;
    setBusy(true);
    const { error } = await supabase.rpc('chat_edit_message', { p_message: message.id, p_body: value });
    setBusy(false);
    if (error) { toast.error(rpcError(error)); return; }
    onSaved(value.trim());
  }
  return (
    <div className="mt-1">
      <Textarea
        autoFocus value={value} rows={Math.min(8, value.split('\n').length + 1)} onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel();
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); }
        }}
        className="text-base sm:text-sm"
      />
      <div className="mt-1.5 flex gap-2">
        <Button size="sm" onClick={save} loading={busy}>Save</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <span className="self-center text-xs text-slate-400">Enter to save · Esc to cancel</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ attachments */
const signedCache = new Map<string, { url: string; exp: number }>();
function useSignedUrl(path: string, download?: string) {
  const key = `${path}|${download ?? ''}`;
  const [url, setUrl] = React.useState<string | null>(() => {
    const c = signedCache.get(key);
    return c && c.exp > Date.now() ? c.url : null;
  });
  React.useEffect(() => {
    if (url) return;
    let alive = true;
    createClient().storage.from('chat-files').createSignedUrl(path, 3600, download ? { download } : undefined).then(({ data }: { data: { signedUrl: string } | null }) => {
      if (!alive || !data?.signedUrl) return;
      signedCache.set(key, { url: data.signedUrl, exp: Date.now() + 50 * 60e3 });
      setUrl(data.signedUrl);
    });
    return () => { alive = false; };
  }, [path, download, key, url]);
  return url;
}

const DRIVE_CHAT_PATH = /^[0-9a-f-]{36}\/gdrive\/[A-Za-z0-9_-]{10,}\//;

function AttachmentView({ a }: { a: ChatAttachment }) {
  if ((a.mime_type ?? '').startsWith('audio/') && (a.duration_ms != null || /^Voice note /.test(a.file_name))) return <ChatVoiceNote a={a} />;
  return <FileAttachmentView a={a} />;
}

function ChatVoiceNote({ a }: { a: ChatAttachment }) {
  const onDrive = DRIVE_CHAT_PATH.test(a.storage_path);
  const driveUrl = `/api/chat/voice?path=${encodeURIComponent(a.storage_path)}`;
  const resolveSrc = React.useCallback(async () => {
    if (onDrive) return driveUrl;
    const { data, error } = await createClient().storage.from('chat-files').createSignedUrl(a.storage_path, 3600);
    if (error || !data?.signedUrl) throw new Error('Could not load the voice note');
    return data.signedUrl as string;
  }, [onDrive, driveUrl, a.storage_path]);
  return (
    <VoiceBubble id={a.storage_path} durationMs={a.duration_ms ?? 0} waveform={a.waveform} resolveSrc={resolveSrc}
      openUrl={onDrive ? `${driveUrl}&open=1` : null} className="w-[min(320px,78vw)]" />
  );
}

function FileAttachmentView({ a }: { a: ChatAttachment }) {
  const isImage = (a.mime_type ?? '').startsWith('image/') && !/svg/.test(a.mime_type ?? '');
  const view = useSignedUrl(a.storage_path);
  const dl = useSignedUrl(a.storage_path, a.file_name);
  if (isImage) {
    return (
      <a href={view ?? '#'} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
        {view
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={view} alt={a.file_name} className="max-h-64 max-w-[min(320px,70vw)] object-cover" loading="lazy" />
          : <div className="flex h-40 w-56 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div>}
      </a>
    );
  }
  return (
    <a href={dl ?? '#'} className="flex max-w-xs items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2 hover:bg-slate-50">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-navy-50 text-navy-700"><FileText className="h-4.5 w-4.5" /></span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-slate-800">{a.file_name}</span>
        <span className="block text-xs text-slate-500">{formatBytes(a.size_bytes)} · Download</span>
      </span>
    </a>
  );
}

/* ================================================================== composer */
interface ComposerHandle { addFiles: (files: File[]) => void }

const Composer = React.forwardRef<ComposerHandle, {
  channel: ChatOverviewRow; title: string; me: string; members: ChatPerson[]; maxMb: number; onSent: (m: ChatMessage) => void;
}>(function Composer({ channel, title, me, members, maxMb, onSent }, ref) {
  const supabase = createClient();
  const draftKey = `nthlift-chat-draft-${channel.channel_id}`;
  const [text, setText] = React.useState(() => {
    try { return localStorage.getItem(draftKey) ?? ''; } catch { return ''; }
  });
  const [files, setFiles] = React.useState<File[]>([]);
  const [sending, setSending] = React.useState(false);
  const [mention, setMention] = React.useState<{ q: string; start: number } | null>(null);
  const [mentionIdx, setMentionIdx] = React.useState(0);
  const picked = React.useRef(new Map<string, string>()); // first name (lower) -> profile id
  const taRef = React.useRef<HTMLTextAreaElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [voiceProgress, setVoiceProgress] = React.useState<number | null>(null);
  const recorder = useVoiceRecorder(sendVoice);

  /** Voice note → Google Drive (NthLift Workspace / Team Chat / …), or chat storage if Drive is off. */
  async function sendVoice(v: RecordedVoice) {
    setVoiceProgress(0);
    try {
      const f = v.file;
      let storage_path: string | null = null;
      const res = await fetch('/api/chat/upload-session', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelId: channel.channel_id, name: f.name, type: f.type, size: f.size }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j.uploadUrl) {
        const driveFile = await new Promise<{ id: string }>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('PUT', j.uploadUrl);
          xhr.setRequestHeader('Content-Type', f.type);
          xhr.upload.onprogress = (e) => { if (e.lengthComputable) setVoiceProgress(e.loaded / e.total); };
          xhr.onload = () => (xhr.status >= 200 && xhr.status < 300
            ? (() => { try { resolve(JSON.parse(xhr.responseText)); } catch { reject(new Error('Unexpected reply from Google Drive')); } })()
            : reject(new Error(`Google Drive upload failed (${xhr.status})`)));
          xhr.onerror = () => reject(new Error('Upload interrupted — check the connection and try again'));
          xhr.send(f);
        });
        storage_path = `${channel.channel_id}/gdrive/${driveFile.id}/${sanitizeFileName(f.name)}`;
      } else if (res.status === 409 && j.error === 'drive_off') {
        const path = `${channel.channel_id}/${crypto.randomUUID().slice(0, 8)}-${sanitizeFileName(f.name)}`;
        const { error } = await supabase.storage.from('chat-files').upload(path, f, { contentType: f.type, upsert: false });
        if (error) throw new Error(error.message);
        storage_path = path;
      } else throw new Error(j.error || 'Could not send the voice note');
      setVoiceProgress(1);
      const { data, error } = await supabase.rpc('chat_send', {
        p_channel: channel.channel_id, p_body: '',
        p_attachments: [{ storage_path, file_name: f.name, mime_type: f.type, size_bytes: f.size, duration_ms: v.duration_ms, waveform: v.waveform }],
        p_mentions: [],
      });
      if (error) throw new Error(rpcError(error));
      onSent((Array.isArray(data) ? data[0] : data) as ChatMessage);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setVoiceProgress(null);
    }
  }

  React.useEffect(() => {
    try { if (text) localStorage.setItem(draftKey, text); else localStorage.removeItem(draftKey); } catch { /* storage unavailable */ }
  }, [text, draftKey]);

  // auto-grow
  React.useLayoutEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`;
  }, [text]);

  const addFiles = React.useCallback((list: File[]) => {
    const ok: File[] = [];
    for (const f of list) {
      if (f.size > maxMb * 1024 * 1024) toast.error(`${f.name} is larger than ${maxMb} MB — share big videos as a Drive / Dropbox link.`);
      else ok.push(f);
    }
    setFiles((cur) => [...cur, ...ok].slice(0, 10));
  }, [maxMb]);
  React.useImperativeHandle(ref, () => ({ addFiles }), [addFiles]);

  const candidates = React.useMemo(() => {
    if (!mention) return [];
    const q = mention.q.toLowerCase();
    return members.filter((p) => p.id !== me && p.is_active && p.full_name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q))).slice(0, 6);
  }, [mention, members, me]);

  function onChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const v = e.target.value;
    setText(v);
    const caret = e.target.selectionStart ?? v.length;
    const m = /(^|\s)@([\p{L}\p{N}._-]*)$/u.exec(v.slice(0, caret));
    if (m && channel.kind === 'channel') { setMention({ q: m[2], start: caret - m[2].length - 1 }); setMentionIdx(0); }
    else setMention(null);
  }

  function pick(p: ChatPerson) {
    if (!mention) return;
    const name = firstName(p.full_name);
    picked.current.set(name.toLowerCase(), p.id);
    const caret = taRef.current?.selectionStart ?? text.length;
    const next = `${text.slice(0, mention.start)}@${name} ${text.slice(caret)}`;
    setText(next);
    setMention(null);
    requestAnimationFrame(() => {
      const pos = mention.start + name.length + 2;
      taRef.current?.focus();
      taRef.current?.setSelectionRange(pos, pos);
    });
  }

  async function send() {
    const body = text.trim();
    if ((!body && !files.length) || sending) return;
    setSending(true);
    try {
      const attachments: ChatAttachment[] = [];
      for (const f of files) {
        const path = `${channel.channel_id}/${crypto.randomUUID().slice(0, 8)}-${sanitizeFileName(f.name)}`;
        const { error } = await supabase.storage.from('chat-files').upload(path, f, { contentType: f.type || 'application/octet-stream', upsert: false });
        if (error) throw new Error(`${f.name}: ${error.message}`);
        attachments.push({ storage_path: path, file_name: f.name, mime_type: f.type || null, size_bytes: f.size });
      }
      // @mentions: people picked from the list whose @Name is still in the text, plus any typed @FirstName of a member
      const ids = new Set<string>();
      for (const m of body.matchAll(/@([\p{L}][\p{L}\p{N}._-]*)/gu)) {
        const key = m[1].toLowerCase();
        const id = picked.current.get(key) ?? members.find((p) => firstName(p.full_name).toLowerCase() === key)?.id;
        if (id && id !== me) ids.add(id);
      }
      const { data, error } = await supabase.rpc('chat_send', {
        p_channel: channel.channel_id, p_body: body, p_attachments: attachments, p_mentions: [...ids],
      });
      if (error) throw new Error(rpcError(error));
      setText('');
      setFiles([]);
      picked.current.clear();
      onSent((Array.isArray(data) ? data[0] : data) as ChatMessage);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSending(false);
      taRef.current?.focus();
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (mention && candidates.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setMentionIdx((i) => (i + 1) % candidates.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setMentionIdx((i) => (i - 1 + candidates.length) % candidates.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(candidates[mentionIdx]); return; }
      if (e.key === 'Escape') { setMention(null); return; }
    }
    const touch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
    if (e.key === 'Enter' && !e.shiftKey && !touch && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
  }

  return (
    <div className="shrink-0 border-t border-border bg-white px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
      {files.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {files.map((f, i) => (
            <span key={`${f.name}-${i}`} className="inline-flex max-w-[220px] items-center gap-1.5 rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-700">
              {f.type.startsWith('image/') ? <ImageIcon className="h-3.5 w-3.5 shrink-0" /> : <FileText className="h-3.5 w-3.5 shrink-0" />}
              <span className="truncate">{f.name}</span>
              <button type="button" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`}><X className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
      )}
      {recorder.state === 'recording' ? (
        <div className="rounded-xl border border-emerald-300 bg-white p-0.5">
          <RecordingBar elapsed={recorder.elapsed} live={recorder.live} onCancel={recorder.cancel} onSend={recorder.send} />
        </div>
      ) : voiceProgress !== null ? (
        <div className="flex h-12 items-center gap-3 rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
          <span>Sending voice note… {Math.round(voiceProgress * 100)}%</span>
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.max(4, voiceProgress * 100)}%` }} /></div>
        </div>
      ) : (
      <div className="relative flex items-end gap-2 rounded-xl border border-slate-300 bg-white p-1.5 focus-within:border-navy-500 focus-within:ring-2 focus-within:ring-navy-100">
        {mention && candidates.length > 0 && (
          <div className="absolute bottom-full left-0 z-20 mb-2 w-64 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
            {candidates.map((p, i) => (
              <button
                key={p.id} type="button" onMouseDown={(e) => { e.preventDefault(); pick(p); }}
                className={cn('flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm', i === mentionIdx ? 'bg-navy-50' : 'hover:bg-slate-50')}
              >
                <Avatar name={p.full_name} src={p.avatar_url} size={22} className="ring-0" />
                <span className="truncate">{p.full_name}</span>
                {p.job_title && <span className="ml-auto truncate text-xs text-slate-400">{p.job_title}</span>}
              </button>
            ))}
          </div>
        )}
        <Button variant="ghost" size="icon" className="shrink-0" onClick={() => fileRef.current?.click()} aria-label="Attach files"><Paperclip className="h-5 w-5" /></Button>
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        <textarea
          ref={taRef}
          value={text}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onBlur={() => setTimeout(() => setMention(null), 150)}
          onPaste={(e) => {
            const pasted = Array.from(e.clipboardData.files);
            if (pasted.length) { e.preventDefault(); addFiles(pasted); }
          }}
          rows={1}
          placeholder={channel.kind === 'dm' ? `Message ${title}` : `Message #${channel.name}`}
          className="max-h-[200px] min-h-9 flex-1 resize-none bg-transparent px-1 py-1.5 text-base leading-snug text-slate-900 outline-none placeholder:text-slate-400 sm:text-sm"
          aria-label="Message"
        />
        {!text.trim() && !files.length && !sending ? (
          <MicButton onClick={recorder.start} busy={recorder.state === 'starting'} className="h-9 w-9" />
        ) : (
          <Button size="icon" className="shrink-0" onClick={send} disabled={sending || (!text.trim() && !files.length)} aria-label="Send">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizontal className="h-4 w-4" />}
          </Button>
        )}
      </div>
      )}
      <p className="mt-1 hidden text-[11px] text-slate-400 sm:block">Enter to send · Shift + Enter for a new line · @ to mention · 🎤 for a voice note · drag files in or paste screenshots</p>
    </div>
  );
});

/* ================================================================== dialogs */
function personOptions(people: Map<string, ChatPerson>, exclude: Set<string>) {
  return [...people.values()].filter((p) => p.is_active && !exclude.has(p.id))
    .map((p) => ({ value: p.id, label: p.full_name, hint: p.job_title ?? undefined }));
}

function NewChannelDialog({ open, onOpenChange, me, people, onCreated }: {
  open: boolean; onOpenChange: (o: boolean) => void; me: string; people: Map<string, ChatPerson>; onCreated: (id: string) => void;
}) {
  const supabase = createClient();
  const [name, setName] = React.useState('');
  const [desc, setDesc] = React.useState('');
  const [priv, setPriv] = React.useState(false);
  const [members, setMembers] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const slug = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40);

  async function create() {
    setBusy(true);
    const { data, error } = await supabase.rpc('chat_create_channel', { p_name: name, p_description: desc, p_is_private: priv, p_members: members });
    setBusy(false);
    if (error) { toast.error(rpcError(error)); return; }
    toast.success(`#${slug} created`);
    onOpenChange(false);
    setName(''); setDesc(''); setPriv(false); setMembers([]);
    onCreated(data as string);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New channel" description="Channels are for a client, a project or a topic.">
        <DialogBody className="space-y-4">
          <Field label="Name" required hint={slug ? `Will appear as #${slug}` : 'e.g. aliya-makeover, reels, shoots'}>
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Aliya Makeover" maxLength={60} />
          </Field>
          <Field label="What is it about?" hint="Optional">
            <Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Briefs, files and updates for the client" maxLength={200} />
          </Field>
          <Field label="Add people" hint={priv ? 'Only these people (and you) can see a private channel' : 'Anyone can also join a public channel later'}>
            <MultiCombobox options={personOptions(people, new Set([me]))} values={members} onChange={setMembers} placeholder="Choose people…" />
          </Field>
          <Checkbox label={<span><Lock className="mr-1 inline h-3.5 w-3.5" /> Make private — only invited people can see it</span>} checked={priv} onChange={(e) => setPriv(e.target.checked)} />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={create} loading={busy} disabled={slug.length < 2}>Create channel</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NewDmDialog({ open, onOpenChange, me, people, onOpened }: {
  open: boolean; onOpenChange: (o: boolean) => void; me: string; people: Map<string, ChatPerson>; onOpened: (id: string) => void;
}) {
  const supabase = createClient();
  const [busy, setBusy] = React.useState(false);
  async function openDm(id: string | null) {
    if (!id) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('chat_open_dm', { p_other: id });
    setBusy(false);
    if (error) { toast.error(rpcError(error)); return; }
    onOpenChange(false);
    onOpened(data as string);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Direct message" description="A private conversation between you and one person." size="sm">
        <DialogBody>
          <Combobox options={personOptions(people, new Set([me]))} value={null} onChange={openDm} placeholder={busy ? 'Opening…' : 'Choose a person…'} searchPlaceholder="Search people…" autoFocus />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function MembersDialog({ open, onOpenChange, channel, me, people, members, canManage, onChanged }: {
  open: boolean; onOpenChange: (o: boolean) => void; channel: ChatOverviewRow; me: string; people: Map<string, ChatPerson>;
  members: { profile_id: string; is_admin: boolean }[]; canManage: boolean; onChanged: () => void;
}) {
  const supabase = createClient();
  const [adding, setAdding] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const inChannel = new Set(members.map((m) => m.profile_id));

  async function add() {
    setBusy(true);
    const { error } = await supabase.rpc('chat_add_members', { p_channel: channel.channel_id, p_members: adding });
    setBusy(false);
    if (error) { toast.error(rpcError(error)); return; }
    toast.success(`Added ${adding.length} ${adding.length === 1 ? 'person' : 'people'}`);
    setAdding([]);
    onChanged();
  }
  async function remove(id: string) {
    const { error } = await supabase.rpc('chat_remove_member', { p_channel: channel.channel_id, p_member: id });
    if (error) { toast.error(rpcError(error)); return; }
    onChanged();
  }

  const sorted = members
    .map((m) => ({ ...m, p: people.get(m.profile_id) }))
    .sort((a, b) => (a.p?.full_name ?? '').localeCompare(b.p?.full_name ?? ''));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`#${channel.name} · ${members.length} members`} description={channel.is_default ? 'Everyone in the company is in this channel.' : undefined}>
        <DialogBody className="space-y-4">
          {!channel.is_default && (
            <div className="flex gap-2">
              <MultiCombobox className="flex-1" options={personOptions(people, inChannel)} values={adding} onChange={setAdding} placeholder="Add people…" />
              <Button onClick={add} loading={busy} disabled={!adding.length}><UserPlus className="h-4 w-4" /> Add</Button>
            </div>
          )}
          <ul className="divide-y divide-slate-100">
            {sorted.map(({ profile_id, is_admin, p }) => (
              <li key={profile_id} className="flex items-center gap-3 py-2">
                <Avatar name={p?.full_name ?? '?'} src={p?.avatar_url} size={30} className="ring-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-800">{p?.full_name ?? 'Former member'}{profile_id === me && ' (you)'}</span>
                  {p?.job_title && <span className="block truncate text-xs text-slate-500">{p.job_title}</span>}
                </span>
                {is_admin && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">Admin</span>}
                {canManage && !channel.is_default && profile_id !== me && (
                  <Button variant="ghost" size="sm" onClick={() => remove(profile_id)}>Remove</Button>
                )}
              </li>
            ))}
          </ul>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function EditChannelDialog({ open, onOpenChange, channel, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; channel: ChatOverviewRow; onSaved: () => void;
}) {
  const supabase = createClient();
  const [name, setName] = React.useState(channel.name ?? '');
  const [desc, setDesc] = React.useState(channel.description ?? '');
  const [busy, setBusy] = React.useState(false);
  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc('chat_update_channel', { p_channel: channel.channel_id, p_name: name, p_description: desc });
    setBusy(false);
    if (error) { toast.error(rpcError(error)); return; }
    toast.success('Channel updated');
    onOpenChange(false);
    onSaved();
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Edit channel" size="sm">
        <DialogBody className="space-y-4">
          <Field label="Name" required><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></Field>
          <Field label="Description"><Input value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={200} /></Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} loading={busy}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
