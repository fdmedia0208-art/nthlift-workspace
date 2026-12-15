import { NextRequest } from 'next/server';
import { z } from 'zod';
import { startUpload } from '@/lib/storage';
import { parse, readJson, storageRoute } from '../_shared';

const body = z.object({
  folderId: z.string().uuid(), name: z.string().min(1).max(300), type: z.string().max(200).default(''),
  size: z.number().int().nonnegative(),
});

/** One-time Google Drive upload link: the browser then sends the file straight to Drive in chunks. */
export async function POST(req: NextRequest) {
  const input = await readJson(req);
  const origin = req.headers.get('origin') ?? req.nextUrl.origin;
  return storageRoute(async (userId) => {
    const b = parse(body, input);
    return startUpload(userId, b.folderId, { name: b.name, type: b.type, size: b.size }, origin);
  });
}
