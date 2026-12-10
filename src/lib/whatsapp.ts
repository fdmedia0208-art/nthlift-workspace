import { fmt } from './dates';
import { PRIORITY_META } from './constants';
import type { TaskPriority } from './types';
import { whatsappLink } from './utils';

/** Public address of the app (same on server and browser, so links render identically). */
export function appOrigin() {
  const env = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '');
  if (env) return env;
  return typeof window !== 'undefined' ? window.location.origin : '';
}

/** Ready-to-send WhatsApp text for a task assignment. */
export function taskWhatsappMessage(t: {
  recipientName?: string | null; taskNumber: number; title: string; clientName?: string | null;
  deadline?: string | null; priority?: TaskPriority; taskId: string; tz: string; origin?: string;
  links?: string[];
  files?: string[];
}) {
  const first = t.recipientName?.trim().split(/\s+/)[0];
  const links = (t.links ?? []).filter(Boolean);
  const files = (t.files ?? []).filter(Boolean);
  return [
    `Hi${first ? ` ${first}` : ''}, you have a new task on NthLift:`,
    `#${t.taskNumber} ${t.title}`,
    t.clientName ? `Client: ${t.clientName}` : null,
    t.deadline ? `Due: ${fmt(t.deadline, t.tz, 'EEE dd MMM, HH:mm')}` : null,
    t.priority && t.priority !== 'normal' ? `Priority: ${PRIORITY_META[t.priority].label}` : null,
    files.length === 1 ? `Project files: ${files[0]}` : null,
    files.length > 1 ? `Project files:\n${files.map((l) => `• ${l}`).join('\n')}` : null,
    links.length === 1 ? `Reference: ${links[0]}` : null,
    links.length > 1 ? `Reference:\n${links.map((l) => `• ${l}`).join('\n')}` : null,
    `Open: ${t.origin ?? appOrigin()}/tasks/${t.taskId}`,
  ].filter(Boolean).join('\n');
}

export function taskWhatsappLink(phone: string | null | undefined, ...args: Parameters<typeof taskWhatsappMessage>) {
  return whatsappLink(phone, taskWhatsappMessage(...args));
}

const MAX_LISTED = 12;

/** One WhatsApp message listing several new tasks for the same person (used by Bulk assign). */
export function bulkTasksWhatsappMessage(t: {
  recipientName?: string | null; tz: string; origin?: string;
  tasks: { taskNumber: number; title: string; clientName?: string | null; deadline?: string | null; priority?: TaskPriority; taskId: string; links?: string[]; files?: string[] }[];
}) {
  if (t.tasks.length === 1) {
    const one = t.tasks[0];
    return taskWhatsappMessage({ ...one, recipientName: t.recipientName, tz: t.tz, origin: t.origin });
  }
  const origin = t.origin ?? appOrigin();
  const first = t.recipientName?.trim().split(/\s+/)[0];
  const sorted = [...t.tasks].sort((a, b) => (a.deadline ?? '').localeCompare(b.deadline ?? ''));
  const lines = [`Hi${first ? ` ${first}` : ''}, you have ${t.tasks.length} new tasks on NthLift:`, ''];
  sorted.slice(0, MAX_LISTED).forEach((x, i) => {
    const bits = [
      x.clientName,
      x.deadline ? `due ${fmt(x.deadline, t.tz, 'EEE dd MMM, HH:mm')}` : null,
      x.priority && x.priority !== 'normal' ? PRIORITY_META[x.priority].label : null,
    ].filter(Boolean).join(' · ');
    lines.push(`${i + 1}. #${x.taskNumber} ${x.title}${bits ? ` — ${bits}` : ''}`);
    for (const l of (x.files ?? []).filter(Boolean)) lines.push(`   Project files: ${l}`);
    for (const l of (x.links ?? []).filter(Boolean)) lines.push(`   Reference: ${l}`);
    lines.push(`   Open: ${origin}/tasks/${x.taskId}`);
  });
  if (sorted.length > MAX_LISTED) lines.push(`…and ${sorted.length - MAX_LISTED} more.`);
  lines.push('', `All your tasks: ${origin}/my-tasks`);
  return lines.join('\n');
}

/** Opens WhatsApp's "Send to…" picker with the text filled in, so it can go to a group. */
export function whatsappShareLink(text: string) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

const MAX_GROUP_LISTED = 25;

/** Summary for the team WhatsApp group: who got which task, sorted by deadline. */
export function groupTasksWhatsappMessage(t: {
  tz: string; origin?: string;
  tasks: { assigneeName?: string | null; taskNumber: number; title: string; clientName?: string | null; deadline?: string | null; priority?: TaskPriority; taskId: string; links?: string[]; files?: string[] }[];
}) {
  const origin = t.origin ?? appOrigin();
  const line = (x: (typeof t.tasks)[number]) => [
    x.assigneeName?.trim().split(/\s+/)[0],
    `#${x.taskNumber} ${x.title}`,
    x.clientName,
    x.deadline ? `due ${fmt(x.deadline, t.tz, 'EEE dd MMM, HH:mm')}` : null,
  ].filter(Boolean).join(' – ') + (x.priority && x.priority !== 'normal' ? ` · ${PRIORITY_META[x.priority].label}` : '');
  if (t.tasks.length === 1) {
    const x = t.tasks[0];
    return [`New task assigned on NthLift:`, line(x), ...(x.files ?? []).filter(Boolean).map((l) => `Project files: ${l}`), ...(x.links ?? []).filter(Boolean).map((l) => `Reference: ${l}`), `Open: ${origin}/tasks/${x.taskId}`].join('\n');
  }
  const sorted = [...t.tasks].sort((a, b) =>
    (a.assigneeName ?? '').localeCompare(b.assigneeName ?? '') || (a.deadline ?? '').localeCompare(b.deadline ?? ''));
  const lines = [`New tasks assigned on NthLift (${t.tasks.length}):`];
  for (const x of sorted.slice(0, MAX_GROUP_LISTED)) {
    lines.push(`• ${line(x)}`);
    for (const l of (x.files ?? []).filter(Boolean)) lines.push(`   📁 ${l}`);
    for (const l of (x.links ?? []).filter(Boolean)) lines.push(`   ↳ ${l}`);
  }
  if (sorted.length > MAX_GROUP_LISTED) lines.push(`…and ${sorted.length - MAX_GROUP_LISTED} more.`);
  lines.push('', `Check your tasks: ${origin}/my-tasks`);
  return lines.join('\n');
}
