import { NextRequest, NextResponse } from 'next/server';
import { getSession, can } from '@/lib/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createRootFolder, exchangeCode } from '@/lib/google-drive';

export async function GET(req: NextRequest) {
  const back = (q: string) => {
    const res = NextResponse.redirect(new URL(`/settings/integrations?drive=${q}`, req.url));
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
    // Which Google account was connected (shown in Settings)
    const who = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tokens.access_token}` } })
      .then((r) => r.json()).catch(() => ({}));
    const root = await createRootFolder(tokens.access_token);
    const admin = createAdminClient();
    if (!admin) return back('no-service-key');
    const { error } = await admin.rpc('save_google_drive_connection', {
      p_refresh_token: tokens.refresh_token, p_email: who.email ?? null, p_root_folder: root,
    });
    if (error) throw new Error(error.message);
    return back('connected');
  } catch (e) {
    console.error('Google Drive connect failed', e);
    return back('failed');
  }
}
