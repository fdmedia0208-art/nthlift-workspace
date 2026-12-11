import { NextRequest, NextResponse } from 'next/server';
import { getSession, can } from '@/lib/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createRootFolder, exchangeCode, shareWithLink } from '@/lib/google-drive';

export async function GET(req: NextRequest) {
  const back = (q: string, detail?: string) => {
    const url = new URL(`/settings/integrations?drive=${q}`, req.url);
    if (detail) url.searchParams.set('detail', detail.slice(0, 300));
    const res = NextResponse.redirect(url);
    res.cookies.delete({ name: 'g_oauth_state', path: '/api/google' });
    return res;
  };
  const session = await getSession();
  if (!session || !can(session, 'settings.manage')) return back('denied');
  const p = req.nextUrl.searchParams;
  if (p.get('error')) return back('cancelled');
  const state = req.cookies.get('g_oauth_state')?.value;
  if (!state || state !== p.get('state') || !p.get('code')) return back('expired');

  try {
    const tokens = await exchangeCode(p.get('code')!, `${req.nextUrl.origin}/api/google/callback`);
    if (!tokens.refresh_token) return back('no-refresh-token');
    if (tokens.scope && !tokens.scope.includes('auth/drive.file')) return back('no-drive-permission');
    // Which Google account was connected (shown in Settings)
    const who = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tokens.access_token}` } })
      .then((r) => r.json()).catch(() => ({}));
    const root = await createRootFolder(tokens.access_token);
    // Team opens files straight in Google Drive (view / download only)
    await shareWithLink(root, tokens.access_token).catch((e) => console.error('Drive link sharing failed', e));
    const admin = createAdminClient();
    if (!admin) return back('no-service-key');
    const { error } = await admin.rpc('save_google_drive_connection', {
      p_refresh_token: tokens.refresh_token, p_email: who.email ?? null, p_root_folder: root,
    });
    if (error) throw new Error(error.message);
    return back('connected');
  } catch (e) {
    const msg = (e as Error).message ?? '';
    console.error('Google Drive connect failed', e);
    if (/has not been used in project|is disabled|accessNotConfigured|SERVICE_DISABLED/i.test(msg)) return back('api-disabled');
    if (/invalid_client|unauthorized_client/i.test(msg)) return back('bad-keys');
    if (/insufficient|scope/i.test(msg)) return back('no-drive-permission');
    return back('failed', msg);
  }
}
