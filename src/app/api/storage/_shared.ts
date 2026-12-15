import 'server-only';
import { NextResponse } from 'next/server';
import { getSession } from '@/lib/session';
import { friendlyStorageError } from '@/lib/storage';

/** Runs a Storage operation for the signed-in user and turns any failure into a readable message. */
export async function storageRoute<T>(fn: (userId: string) => Promise<T>) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Your session ended. Please sign in again.' }, { status: 401 });
  try {
    const data = await fn(session.userId);
    return NextResponse.json({ ok: true, data: data ?? null });
  } catch (e) {
    const { message, status } = friendlyStorageError(e);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function readJson(req: Request) {
  return (await req.json().catch(() => null)) ?? {};
}

import type { ZodType } from 'zod';
import { StorageError } from '@/lib/storage';
/** Validates input; a bad request becomes a readable StorageError. */
export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (!r.success) throw new StorageError(r.error.issues[0]?.message || 'Invalid request');
  return r.data;
}
