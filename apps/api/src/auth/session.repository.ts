import { Inject, Injectable, NotFoundException } from '@nestjs/common';

import type { Prisma } from '../generated/prisma/client.js';
import { Prisma as PrismaNamespace } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Persistence for session revocation.
 *
 * AuthModule owns `user_sessions` writes. Revocation updates only ownership
 * and revocation timestamps: it never reads, writes or logs token values, so
 * it is independent of the unresolved refresh-token hash contract (M1).
 *
 * Every credential row that belongs to a revoked session is marked revoked in
 * the same caller-owned READ COMMITTED transaction. Ownership predicates
 * always include `userId`, so one user cannot revoke another user's rows.
 */
@Injectable()
export class SessionRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  transaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => operation(tx), {
      isolationLevel: PrismaNamespace.TransactionIsolationLevel.ReadCommitted,
    });
  }

  /**
   * Revoke one session owned by `userId` and all refresh tokens linked to it.
   *
   * Repeating the operation on an owned, already revoked session is a no-op
   * that still ensures every token row for the session is revoked. A session
   * that does not exist for this user is reported as 404 without revealing
   * whether another user owns that id.
   */
  async revokeOwnedSession(
    tx: Prisma.TransactionClient,
    userId: string,
    sessionId: string,
    revokedAt: Date,
  ): Promise<void> {
    const updated = await tx.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt },
    });

    if (updated.count === 0) {
      const existing = await tx.userSession.findFirst({
        where: { id: sessionId, userId },
        select: { id: true },
      });
      if (existing === null) {
        throw new NotFoundException();
      }
    }

    await tx.refreshToken.updateMany({
      where: { sessionId, userId, revokedAt: null },
      data: { revokedAt },
    });
  }

  /**
   * Revoke every active session owned by `userId` and all their refresh
   * tokens. Already revoked sessions and tokens are left unchanged.
   */
  async revokeAllOwnedSessions(
    tx: Prisma.TransactionClient,
    userId: string,
    revokedAt: Date,
  ): Promise<void> {
    await tx.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt },
    });
    await tx.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt },
    });
  }
}
