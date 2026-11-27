/**
 * One live channel per accepted visit. The customer joins it from the map.
 * When the engineer shares a position or says they will be late, the map updates
 * without the customer refreshing.
 */
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { loadActiveUser } from '../auth/service.ts';
import { verifyAccessToken } from '../auth/tokens.ts';
import { httpConfig } from '../config/auth.ts';
import { pool } from '../db/client.ts';
import { getCustomerTracking, type CustomerTracking } from '../tracking/service.ts';

let io: Server | null = null;

export function attachRealtime(server: HttpServer): void {
  io = new Server(server, {
    cors: { origin: httpConfig.webOrigin, credentials: true },
  });

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== 'string' || token.length === 0) {
        next(new Error('Sign in required'));
        return;
      }
      const payload = verifyAccessToken(token);
      socket.data.userId = payload.sub;
      next();
    } catch {
      next(new Error('Sign in required'));
    }
  });

  io.on('connection', (socket) => {
    socket.on('watch-job', async (reference: unknown) => {
      if (typeof reference !== 'string' || !socket.data.userId) return;
      const user = await loadActiveUser(socket.data.userId as string).catch(() => null);
      if (!user || user.role !== 'CUSTOMER') return;

      const owned = await pool.query(
        `SELECT 1
           FROM jobs j
           JOIN customers c ON c.id = j.customer_id
          WHERE j.reference = $1 AND c.user_id = $2 AND j.state = 'ACCEPTED'`,
        [reference, user.id],
      );
      if (owned.rowCount === 0) return;
      await socket.join(`job:${reference}`);
    });
  });
}

export async function referenceForAssignment(assignmentId: string): Promise<string | null> {
  const found = await pool.query<{ reference: string }>(
    `SELECT j.reference
       FROM assignments a
       JOIN jobs j ON j.id = a.job_id
      WHERE a.id = $1`,
    [assignmentId],
  );
  return found.rows[0]?.reference ?? null;
}

/** Sends the latest route to whoever is watching this visit. No-op before the server listens. */
export async function pushTracking(reference: string): Promise<void> {
  if (!io) return;
  const owner = await pool.query<{ userId: string }>(
    `SELECT c.user_id AS "userId"
       FROM jobs j
       JOIN customers c ON c.id = j.customer_id
      WHERE j.reference = $1`,
    [reference],
  );
  const userId = owner.rows[0]?.userId;
  if (!userId) return;

  let tracking: CustomerTracking;
  try {
    tracking = await getCustomerTracking(userId, reference);
  } catch {
    return;
  }
  io.to(`job:${reference}`).emit('tracking', tracking);
}
