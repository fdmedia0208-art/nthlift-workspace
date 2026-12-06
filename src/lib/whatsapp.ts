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
}) {
  const first = t.recipientName?.trim().split(/\s+/)[0];
  return [
    `Hi${first ? ` ${first}` : ''}, you have a new task on NthLift:`,
    `#${t.taskNumber} ${t.title}`,
    t.clientName ? `Client: ${t.clientName}` : null,
    t.deadline ? `Due: ${fmt(t.deadline, t.tz, 'EEE dd MMM, HH:mm')}` : null,
    t.priority && t.priority !== 'normal' ? `Priority: ${PRIORITY_META[t.priority].label}` : null,
    `Open: ${t.origin ?? appOrigin()}/tasks/${t.taskId}`,
  ].filter(Boolean).join('\n');
}

export function taskWhatsappLink(phone: string | null | undefined, ...args: Parameters<typeof taskWhatsappMessage>) {
  return whatsappLink(phone, taskWhatsappMessage(...args));
}
