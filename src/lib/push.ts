import 'server-only';
import * as webpush from 'web-push';
import { createAdminClient } from './supabase/admin';
import { VAPID_PUBLIC_KEY } from './push-public';

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;

let vapidReady: Promise<boolean> | null = null;

/** Loads the Web Push signing key from Supabase Vault (service role only) once per server instance. */
async function ensureVapid(admin: Admin): Promise<boolean> {
  if (!vapidReady) {
    vapidReady = (async () => {
      const envKey = process.env.VAPID_PRIVATE_KEY;
      let key = envKey;
      if (!key) {
        const { data } = await admin.rpc('get_push_config');
        key = (data as { vapid_private_key?: string } | null)?.vapid_private_key ?? undefined;
      }
      if (!key) return false;
      webpush.setVapidDetails('mailto:workspace@nthlift.com', VAPID_PUBLIC_KEY, key);
      return true;
    })().catch(() => false);
  }
  const ok = await vapidReady;
  if (!ok) vapidReady = null; // retry on the next call
  return ok;
}

export interface PushPayload { title: string; body?: string; url?: string; tag?: string }

/** Sends to every device of one person. Removes subscriptions the browser reports as gone. */
export async function sendPushToProfile(profileId: string, payload: PushPayload) {
  const admin = createAdminClient();
  if (!admin) return { sent: 0, removed: 0, error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server' };
  if (!(await ensureVapid(admin))) return { sent: 0, removed: 0, error: 'Push signing key is not configured' };

  const { data: subs } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth, failure_count').eq('profile_id', profileId);
  let sent = 0;
  let removed = 0;
  const body = JSON.stringify(payload);
  for (const s of (subs ?? []) as { id: string; endpoint: string; p256dh: string; auth: string; failure_count: number }[]) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 60 * 60 * 24, urgency: 'high' });
      sent++;
      await admin.from('push_subscriptions').update({ last_success_at: new Date().toISOString(), failure_count: 0 }).eq('id', s.id);
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410 || s.failure_count >= 9) {
        await admin.from('push_subscriptions').delete().eq('id', s.id);
        removed++;
      } else {
        await admin.from('push_subscriptions').update({ failure_count: s.failure_count + 1 }).eq('id', s.id);
      }
    }
  }
  return { sent, removed, devices: subs?.length ?? 0 };
}

/** Delivers one notification row (called by the database webhook). Idempotent via notifications.pushed_at. */
export async function deliverNotification(notificationId: string) {
  const admin = createAdminClient();
  if (!admin) return { error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server' };
  const { data: n } = await admin.from('notifications')
    .select('id, recipient_id, title, body, link, pushed_at').eq('id', notificationId).maybeSingle();
  if (!n) return { error: 'not_found' };
  if (n.pushed_at) return { skipped: 'already_pushed' };
  await admin.from('notifications').update({ pushed_at: new Date().toISOString() }).eq('id', n.id).is('pushed_at', null);
  return sendPushToProfile(n.recipient_id, { title: n.title, body: n.body ?? undefined, url: n.link ?? '/notifications', tag: n.link?.startsWith('/chat/') ? n.link : n.id });  // one alert per chat, replaced by the newest
}
