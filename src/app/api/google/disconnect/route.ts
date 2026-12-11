import { NextResponse } from 'next/server';
import { getSession, can } from '@/lib/session';
import { createAdminClient } from '@/lib/supabase/admin';

export async function POST() {
  const session = await getSession();
  if (!session || !can(session, 'settings.manage')) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY' }, { status: 500 });
  const { error } = await admin.rpc('disconnect_google_drive');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
