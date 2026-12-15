import { z } from 'zod';
import { deleteItem, moveItem, renameItem } from '@/lib/storage';
import { parse, readJson, storageRoute } from '../_shared';

const patch = z.object({
  kind: z.enum(['file', 'folder']), id: z.string().uuid(),
  name: z.string().trim().min(1, 'The name can’t be empty.').max(255, 'That name is too long.').optional(),
  parentId: z.string().uuid().optional(),
});
const del = z.object({ kind: z.enum(['file', 'folder']), id: z.string().uuid() });

/** Rename (name) and/or move (parentId) a file or folder. */
export async function PATCH(req: Request) {
  const input = await readJson(req);
  return storageRoute(async (userId) => {
    const b = parse(patch, input);
    if (b.name) await renameItem(userId, b.kind, b.id, b.name);
    if (b.parentId) await moveItem(userId, b.kind, b.id, b.parentId);
    return null;
  });
}

/** Delete → moved to the Google Drive trash (restorable there for 30 days). */
export async function DELETE(req: Request) {
  const input = await readJson(req);
  return storageRoute(async (userId) => {
    const b = parse(del, input);
    await deleteItem(userId, b.kind, b.id);
    return null;
  });
}
