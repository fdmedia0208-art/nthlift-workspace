import { z } from 'zod';
import { copyFile } from '@/lib/storage';
import { parse, readJson, storageRoute } from '../_shared';

const body = z.object({ fileId: z.string().uuid(), folderId: z.string().uuid() });

export async function POST(req: Request) {
  const input = await readJson(req);
  return storageRoute(async (userId) => {
    const b = parse(body, input);
    return { id: await copyFile(userId, b.fileId, b.folderId) };
  });
}
