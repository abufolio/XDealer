import { Inject, Injectable } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';

export interface SessionIdentityRow {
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

/**
 * Read-only identity/session lookup for the authentication guard.
 *
 * Sessions are owned by AuthModule. The user row is read only to verify that
 * the persisted account is active and not deleted. This repository performs no
 * writes and never selects tokens, passwords or other credential material.
 */
@Injectable()
export class AuthRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  findSessionIdentity(sessionId: string, userId: string): Promise<SessionIdentityRow | null> {
    return this.prisma.userSession.findFirst({
      where: { id: sessionId, userId },
      select: {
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
      },
    });
  }
}
