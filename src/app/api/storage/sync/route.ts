import { z } from 'zod';
import { syncFolder } from '@/lib/storage';
import { parse, readJson, storageRoute } from '../_shared';

export const maxDuration = 60;
const body = z.object({ folderId: z.string().uuid() });

/** Picks up renames, moves and deletions made directly in Google Drive. */
export async function POST(req: Request) {
  const input = await readJson(req);
  return storageRoute(async (userId) => syncFolder(userId, parse(body, input).folderId));
}
