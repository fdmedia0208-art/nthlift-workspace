import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { NOTIFICATION_TYPES } from '@/lib/constants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Scheduled maintenance:
 *  1. flags overdue tasks + sends 24h deadline reminders (public.run_scheduled_jobs)
 *  2. sends queued email notifications when RESEND_API_KEY is configured and email is enabled
 * Called by Vercel Cron (vercel.json) with `Authorization: Bearer $CRON_SECRET`,
 * or by any scheduler. pg_cron in the database also runs step 1 every 15 minutes.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY not configured' }, { status: 500 });

  const { data: jobs, error } = await admin.rpc('run_scheduled_jobs');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const email = await sendEmailQueue(admin);
  return NextResponse.json({ ok: true, jobs, email });
}

async function sendEmailQueue(admin: NonNullable<ReturnType<typeof createAdminClient>>) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) return { status: 'not_configured' };
  const { data: settings } = await admin.from('company_settings').select('email_notifications_enabled, company_name').eq('id', 1).single();
  if (!settings?.email_notifications_enabled) return { status: 'disabled_in_settings' };

  const since = new Date(Date.now() - 2 * 86400e3).toISOString();
  const { data: queue } = await admin
    .from('notifications')
    .select('id, title, body, link, type, recipient:profiles!notifications_recipient_id_fkey(email, full_name, notification_prefs, is_active)')
    .is('emailed_at', null).gte('created_at', since).order('created_at').limit(200);

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? '';
  let sent = 0, skipped = 0, failed = 0;
  const known = new Set(NOTIFICATION_TYPES.map((t) => t.type));
  for (const n of (queue ?? []) as unknown as { id: string; title: string; body: string | null; link: string | null; type: string; recipient: { email: string; full_name: string; notification_prefs: { email?: boolean; types?: Record<string, boolean> }; is_active: boolean } | null }[]) {
    const r = n.recipient;
    const wants = r?.is_active && r.notification_prefs?.email && r.notification_prefs?.types?.[n.type] !== false && known.has(n.type);
    if (wants) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from, to: r!.email, subject: `${n.title} — ${settings.company_name}`,
          html: `<div style="font-family:system-ui,sans-serif;max-width:520px"><h2 style="color:#0B1F4B;font-size:18px">${escapeHtml(n.title)}</h2>
            <p style="color:#334155">${escapeHtml(n.body ?? '')}</p>
            ${n.link ? `<p><a href="${appUrl}${n.link}" style="display:inline-block;background:#0B1F4B;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Open in workspace</a></p>` : ''}
            <p style="color:#94A3B8;font-size:12px">You can change email preferences in Settings → Profile & notifications.</p></div>`,
        }),
      });
      if (!res.ok) { failed++; continue; }
      sent++;
    } else skipped++;
    await admin.from('notifications').update({ emailed_at: new Date().toISOString() }).eq('id', n.id);
  }
  return { status: 'ok', sent, skipped, failed };
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
