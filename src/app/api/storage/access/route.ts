import { z } from 'zod';
import { setAccess } from '@/lib/storage';
import { parse, readJson, storageRoute } from '../_shared';

const body = z.object({ clientId: z.string().uuid(), profileId: z.string().uuid(), level: z.enum(['viewer', 'editor']).nullable() });

/** Storage admins give someone Viewer / Editor access to one client (or remove it). */
export async function POST(req: Request) {
  const input = await readJson(req);
  return storageRoute(async (userId) => {
    const b = parse(body, input);
    await setAccess(userId, b.clientId, b.profileId, b.level);
    return null;
  });
}
