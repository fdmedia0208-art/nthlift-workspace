import { NextResponse, type NextRequest } from 'next/server';
import { deliverNotification } from '@/lib/push';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Called by the database (pg_net) right after a notification is created. */
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  let id: string | undefined;
  try { id = (await req.json())?.notification_id; } catch { /* ignore */ }
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'notification_id required' }, { status: 400 });
  const result = await deliverNotification(id);
  return NextResponse.json(result, { status: 'error' in result && result.error && result.error !== 'not_found' ? 500 : 200 });
}
