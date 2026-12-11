import { NextRequest, NextResponse } from 'next/server';
import { getSession, can } from '@/lib/session';
import { DRIVE_SCOPES, googleClientId, googleOAuthConfigured } from '@/lib/google-drive';

/** Admin starts "Connect Google Drive": send them to Google's consent screen. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !can(session, 'settings.manage')) return NextResponse.redirect(new URL('/dashboard', req.url));
  if (!googleOAuthConfigured()) return NextResponse.redirect(new URL('/settings/integrations?drive=missing-keys', req.url));
  const state = crypto.randomUUID();
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: googleClientId(),
    redirect_uri: `${req.nextUrl.origin}/api/google/callback`,
    response_type: 'code',
    scope: DRIVE_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  }).toString();
  const res = NextResponse.redirect(url);
  res.cookies.set('g_oauth_state', state, { httpOnly: true, secure: true, sameSite: 'lax', path: '/api/google', maxAge: 600 });
  return res;
}
