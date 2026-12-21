import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';

import { CLOCK, type Clock } from '../common/clock.js';
import { canonicalUuid } from '../common/uuid.js';
import { SessionRepository } from './session.repository.js';

function requireAuthenticatedUuid(value: unknown): string {
  const canonical = canonicalUuid(value);
  if (canonical === null) {
    throw new UnauthorizedException({ code: 'AUTH_INVALID_TOKEN' });
  }
  return canonical;
}

/**
 * Session revocation operations supported by the current schema.
 *
 * Only `revokedAt` timestamps are written. Refresh-token rotation, token
 * issuance, hash algorithms and cleanup jobs stay outside this service. Each
 * operation runs in a caller-owned READ COMMITTED transaction so the session
 * row and its credential rows change atomically.
 *
 * No audit event is written: authentication/session audit event names and
 * payloads are not approved yet.
 */
@Injectable()
export class SessionService {
  constructor(
    @Inject(SessionRepository) private readonly repository: SessionRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Logout the session identified by the trusted principal only. */
  async logoutCurrentSession(userId: string, sessionId: string): Promise<void> {
    const actorUserId = requireAuthenticatedUuid(userId);
    const canonicalSessionId = requireAuthenticatedUuid(sessionId);
    const revokedAt = this.currentTime();
    await this.repository.transaction((tx) =>
      this.repository.revokeOwnedSession(tx, actorUserId, canonicalSessionId, revokedAt),
    );
  }

  /** Revoke one named session only when it belongs to the caller. */
  async revokeOwnedSession(userId: string, sessionId: string): Promise<void> {
    const actorUserId = requireAuthenticatedUuid(userId);
    const canonicalSessionId = requireAuthenticatedUuid(sessionId);
    const revokedAt = this.currentTime();
    await this.repository.transaction((tx) =>
      this.repository.revokeOwnedSession(tx, actorUserId, canonicalSessionId, revokedAt),
    );
  }

  /** Revoke every active session belonging to the authenticated user. */
  async revokeAllSessions(userId: string): Promise<void> {
    const actorUserId = requireAuthenticatedUuid(userId);
    const revokedAt = this.currentTime();
    await this.repository.transaction((tx) =>
      this.repository.revokeAllOwnedSessions(tx, actorUserId, revokedAt),
    );
  }

  private currentTime(): Date {
    const now = this.clock();
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
      throw new Error('Invalid clock value.');
    }
    return now;
  }
}
