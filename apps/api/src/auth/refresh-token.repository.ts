import { Inject, Injectable } from '@nestjs/common';

import type { Prisma } from '../generated/prisma/client.js';
import { Prisma as PrismaNamespace } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export type IssuanceAuthMethod = 'otp' | 'password' | 'telegram';

export interface ActiveUserRow {
  readonly id: string;
}

export interface IssuanceSessionRow {
  readonly id: string;
  readonly userId: string;
  readonly revokedAt: Date | null;
  readonly expiresAt: Date;
  readonly user: {
    readonly id: string;
    readonly status: string;
    readonly deletedAt: Date | null;
  };
}

export interface RefreshTokenLookupRow {
  readonly id: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly tokenHash: string;
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
  readonly replacedBy: string | null;
  readonly session: {
    readonly id: string;
    readonly userId: string;
    readonly revokedAt: Date | null;
    readonly expiresAt: Date;
    readonly user: {
      readonly id: string;
      readonly status: string;
      readonly deletedAt: Date | null;
    };
  };
}

export interface CreateSessionInput {
  readonly id: string;
  readonly userId: string;
  readonly authMethod: IssuanceAuthMethod;
  readonly userAgent?: string;
  readonly ipHash?: string;
  readonly createdAt: Date;
  readonly lastSeenAt: Date;
  readonly expiresAt: Date;
  readonly revokedAt: null;
}

export interface CreateRefreshTokenInput {
  readonly id: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly tokenHash: string;
  readonly expiresAt: Date;
  readonly revokedAt: null;
  readonly replacedBy: null;
  readonly createdAt: Date;
}

export interface ConsumeRefreshTokenInput {
  readonly id: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly tokenHash: string;
  readonly replacedBy: string;
  readonly now: Date;
}

const SESSION_SELECT = {
  id: true,
  userId: true,
  revokedAt: true,
  expiresAt: true,
  user: {
    select: {
      id: true,
      status: true,
      deletedAt: true,
    },
  },
} as const;

/**
 * Persistence for refresh-token issuance and one-time rotation.
 *
 * AuthModule owns `user_sessions` and `refresh_tokens`. Every operation runs in
 * a caller-owned READ COMMITTED transaction. Ownership predicates always carry
 * `userId`; a token is looked up only by its SHA-256 digest.
 *
 * Lock order: session row first (`lockActiveSession` / `revokeSessionFamily`),
 * then refresh-token rows. Rotation uses an atomic compare-and-set predicate
 * on `refresh_tokens` (`revokedAt IS NULL AND replacedBy IS NULL AND
 * expiresAt > now`) so two concurrent requests cannot both consume the same
 * token. PostgreSQL row-lock behavior is proven by the concurrent rotation
 * test in `refresh-token.pg.test.ts`.
 */
@Injectable()
export class RefreshTokenRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  transaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => operation(tx), {
      isolationLevel: PrismaNamespace.TransactionIsolationLevel.ReadCommitted,
    });
  }

  findActiveUser(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<ActiveUserRow | null> {
    return tx.user.findFirst({
      where: { id: userId, status: 'active', deletedAt: null },
      select: { id: true },
    });
  }

  findSessionForIssuance(
    tx: Prisma.TransactionClient,
    sessionId: string,
    userId: string,
  ): Promise<IssuanceSessionRow | null> {
    return tx.userSession.findFirst({
      where: { id: sessionId, userId },
      select: SESSION_SELECT,
    });
  }

  createSession(
    tx: Prisma.TransactionClient,
    input: CreateSessionInput,
  ): Promise<IssuanceSessionRow> {
    return tx.userSession.create({
      data: {
        id: input.id,
        userId: input.userId,
        authMethod: input.authMethod,
        ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
        ...(input.ipHash === undefined ? {} : { ipHash: input.ipHash }),
        createdAt: input.createdAt,
        lastSeenAt: input.lastSeenAt,
        expiresAt: input.expiresAt,
        revokedAt: input.revokedAt,
      },
      select: SESSION_SELECT,
    });
  }

  createRefreshToken(
    tx: Prisma.TransactionClient,
    input: CreateRefreshTokenInput,
  ): Promise<{ readonly id: string; readonly expiresAt: Date }> {
    return tx.refreshToken.create({
      data: {
        id: input.id,
        userId: input.userId,
        sessionId: input.sessionId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        revokedAt: input.revokedAt,
        replacedBy: input.replacedBy,
        createdAt: input.createdAt,
      },
      select: { id: true, expiresAt: true },
    });
  }

  findRefreshToken(
    tx: Prisma.TransactionClient,
    tokenHash: string,
  ): Promise<RefreshTokenLookupRow | null> {
    return tx.refreshToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        userId: true,
        sessionId: true,
        tokenHash: true,
        expiresAt: true,
        revokedAt: true,
        replacedBy: true,
        session: {
          select: SESSION_SELECT,
        },
      },
    });
  }

  /**
   * Lock the session row and confirm it is still active and before its
   * absolute expiry. The `lastSeenAt` update is the lock acquisition; a count
   * of zero means the session is revoked, expired or absent.
   */
  async lockActiveSession(
    tx: Prisma.TransactionClient,
    sessionId: string,
    userId: string,
    now: Date,
  ): Promise<boolean> {
    const result = await tx.userSession.updateMany({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: { lastSeenAt: now },
    });
    return result.count === 1;
  }

  /**
   * Atomic one-time consume of a refresh token. The compare-and-set predicate
   * makes a second concurrent consume see count 0.
   */
  async consumeRefreshToken(
    tx: Prisma.TransactionClient,
    input: ConsumeRefreshTokenInput,
  ): Promise<boolean> {
    const result = await tx.refreshToken.updateMany({
      where: {
        id: input.id,
        userId: input.userId,
        sessionId: input.sessionId,
        tokenHash: input.tokenHash,
        revokedAt: null,
        replacedBy: null,
        expiresAt: { gt: input.now },
      },
      data: {
        revokedAt: input.now,
        replacedBy: input.replacedBy,
      },
    });
    return result.count === 1;
  }

  /** Revoke the whole session family: session first, then every active token. */
  async revokeSessionFamily(
    tx: Prisma.TransactionClient,
    userId: string,
    sessionId: string,
    revokedAt: Date,
  ): Promise<void> {
    await tx.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt },
    });
    await tx.refreshToken.updateMany({
      where: { sessionId, userId, revokedAt: null },
      data: { revokedAt },
    });
  }
}
