import { z } from 'zod';
import { createFolder } from '@/lib/storage';
import { parse, readJson, storageRoute } from '../_shared';

const body = z.object({ parentId: z.string().uuid(), name: z.string().trim().min(1, 'Give the folder a name.').max(200, 'That name is too long.') });

/** New folder (any depth) inside a client's storage. */
export async function POST(req: Request) {
  const input = await readJson(req);
  return storageRoute(async (userId) => {
    const b = parse(body, input);
    const f = await createFolder(userId, b.parentId, b.name);
    return { id: f.id, name: f.name };
  });
}
