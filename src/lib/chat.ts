// Team chat: shared types and small helpers (client + server safe).

export interface ChatOverviewRow {
  channel_id: string;
  kind: 'channel' | 'dm';
  name: string | null;
  description: string | null;
  is_private: boolean;
  is_default: boolean;
  is_member: boolean;
  is_admin: boolean;
  muted: boolean;
  member_count: number;
  last_message_at: string | null;
  unread: number;
  dm_other_id: string | null;
  last_body: string | null;
  last_author_id: string | null;
}

export interface ChatAttachment {
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  /** voice notes only */
  duration_ms?: number | null;
  waveform?: number[] | null;
}

export interface ChatMessage {
  id: string;
  channel_id: string;
  author_id: string | null;
  body: string;
  attachments: ChatAttachment[];
  mentions: string[];
  edited_at: string | null;
  deleted_at: string | null;
  created_at: string;
}

export interface ChatPerson {
  id: string;
  full_name: string;
  avatar_url: string | null;
  job_title: string | null;
  is_active: boolean;
}

export const CHAT_PAGE_SIZE = 50;
export const CHAT_MAX_FILE_MB = 50; // storage bucket limit

export function firstName(name?: string | null) {
  return (name ?? '').trim().split(/\s+/)[0] || 'Someone';
}

export function channelTitle(c: Pick<ChatOverviewRow, 'kind' | 'name' | 'dm_other_id'>, people: Map<string, ChatPerson>) {
  if (c.kind === 'dm') return people.get(c.dm_other_id ?? '')?.full_name ?? 'Former member';
  return `#${c.name}`;
}

/** Splits message text into plain text, links and @mentions for display. */
export type ChatToken = { t: 'text' | 'link' | 'mention'; v: string };
const TOKEN_RE = /(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])|(@[\p{L}][\p{L}\p{N}._-]*)/gu;
export function tokenize(body: string): ChatToken[] {
  const out: ChatToken[] = [];
  let last = 0;
  for (const m of body.matchAll(TOKEN_RE)) {
    const i = m.index ?? 0;
    if (i > last) out.push({ t: 'text', v: body.slice(last, i) });
    out.push({ t: m[1] ? 'link' : 'mention', v: m[0] });
    last = i + m[0].length;
  }
  if (last < body.length) out.push({ t: 'text', v: body.slice(last) });
  return out;
}
