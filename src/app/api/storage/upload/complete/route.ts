import { z } from 'zod';
import { completeUpload } from '@/lib/storage';
import { parse, readJson, storageRoute } from '../../_shared';

const body = z.object({ folderId: z.string().uuid(), driveFileId: z.string().regex(/^[A-Za-z0-9_-]{10,200}$/) });

/** Confirms a finished upload with Google Drive and records it (safe to call twice). */
export async function POST(req: Request) {
  const input = await readJson(req);
  return storageRoute(async (userId) => {
    const b = parse(body, input);
    return completeUpload(userId, b.folderId, b.driveFileId);
  });
}
