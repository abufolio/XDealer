import { randomUUID } from 'node:crypto';

import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';

import { CLOCK, type Clock } from '../common/clock.js';
import { canonicalUuid } from '../common/uuid.js';
import {
  ACCESS_TOKEN_KEYRING,
  type AccessTokenKeyring,
} from './access-token-keyring.js';
import { AccessTokenSigner, type SignedAccessToken } from './access-token.signer.js';
import {
  canonicalRefreshToken,
  constantTimeEqualHash,
  generateRefreshToken,
  hashRefreshToken,
  refreshTokenExpiry,
  SESSION_ABSOLUTE_MS,
} from './refresh-token.crypto.js';
import {
  RefreshTokenRepository,
  type IssuanceAuthMethod,
  type IssuanceSessionRow,
  type RefreshTokenLookupRow,
} from './refresh-token.repository.js';
import type { Prisma } from '../generated/prisma/client.js';

const AUTH_METHODS: readonly IssuanceAuthMethod[] = ['otp', 'password', 'telegram'];
const MAX_USER_AGENT_LENGTH = 255;
const MAX_IP_HASH_LENGTH = 64;

/**
 * Trusted internal identity input. Only code that has already verified the
 * user (future OTP, password or Telegram flows) may call this service. It is
 * never bound to an HTTP route for initial issuance.
 */
export interface VerifiedIdentityInput {
  readonly userId: string;
  readonly authMethod: IssuanceAuthMethod;
  readonly userAgent?: string;
  readonly ipHash?: string;
  readonly sessionId?: string;
}

export interface IssuedCredentials {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly tokenType: 'Bearer';
  readonly expiresIn: number;
  readonly accessTokenExpiresAt: Date;
  readonly refreshTokenExpiresAt: Date;
}

type RotationOutcome =
  | { readonly kind: 'success'; readonly credentials: IssuedCredentials }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'reuse' };

class RotationConflictError extends Error {}

export class CredentialIssuanceError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'CredentialIssuanceError';
  }
}

function invalidToken(): never {
  throw new UnauthorizedException({ code: 'AUTH_INVALID_TOKEN' });
}

function reuseDetected(): never {
  throw new UnauthorizedException({ code: 'AUTH_REFRESH_REUSE' });
}

/**
 * Internal credential issuance boundary.
 *
 * `issueForVerifiedIdentity` accepts only a trusted, already-verified identity
 * and creates or uses an eligible `UserSession`. `rotateRefreshToken` supports
 * the refresh endpoint with strict one-time rotation and whole-session reuse
 * revocation. Authorization stays in `PersistedAuthorizationProvider`; tokens
 * carry no role, permission or company claims.
 */
@Injectable()
export class CredentialIssuanceService {
  constructor(
    @Inject(RefreshTokenRepository)
    private readonly repository: RefreshTokenRepository,
    @Inject(AccessTokenSigner) private readonly signer: AccessTokenSigner,
    @Inject(ACCESS_TOKEN_KEYRING) private readonly keyring: AccessTokenKeyring,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async issueForVerifiedIdentity(
    input: VerifiedIdentityInput,
    tx?: Prisma.TransactionClient,
  ): Promise<IssuedCredentials> {
    if (!this.keyring.configured) {
      throw new CredentialIssuanceError('ACCESS_TOKEN_SIGNING_NOT_CONFIGURED');
    }
    const parsed = this.parseVerifiedIdentity(input);
    const now = this.currentTime();

    const run = async (transaction: Prisma.TransactionClient): Promise<IssuedCredentials> => {
      const tx = transaction;
      const activeUser = await this.repository.findActiveUser(tx, parsed.userId);
      if (activeUser === null) {
        throw new CredentialIssuanceError('USER_NOT_ELIGIBLE');
      }

      let session: IssuanceSessionRow;
      if (parsed.sessionId !== undefined) {
        const locked = await this.repository.lockActiveSession(
          tx,
          parsed.sessionId,
          parsed.userId,
          now,
        );
        if (!locked) {
          throw new CredentialIssuanceError('SESSION_NOT_ELIGIBLE');
        }
        const existing = await this.repository.findSessionForIssuance(
          tx,
          parsed.sessionId,
          parsed.userId,
        );
        if (
          existing === null ||
          existing.id !== parsed.sessionId ||
          existing.userId !== parsed.userId ||
          existing.revokedAt !== null ||
          !Number.isFinite(existing.expiresAt.getTime()) ||
          existing.expiresAt.getTime() <= now.getTime() ||
          existing.user.id !== parsed.userId ||
          existing.user.status !== 'active' ||
          existing.user.deletedAt !== null
        ) {
          throw new CredentialIssuanceError('SESSION_NOT_ELIGIBLE');
        }
        session = existing;
      } else {
        const sessionId = randomUUID();
        session = await this.repository.createSession(tx, {
          id: sessionId,
          userId: parsed.userId,
          authMethod: parsed.authMethod,
          ...(parsed.userAgent === undefined ? {} : { userAgent: parsed.userAgent }),
          ...(parsed.ipHash === undefined ? {} : { ipHash: parsed.ipHash }),
          createdAt: now,
          lastSeenAt: now,
          // UserSession.expiresAt is the absolute session boundary (90 days).
          expiresAt: new Date(now.getTime() + SESSION_ABSOLUTE_MS),
          revokedAt: null,
        });
      }

      const refreshExpiresAt = refreshTokenExpiry(now, session.expiresAt);
      if (refreshExpiresAt.getTime() <= now.getTime()) {
        throw new CredentialIssuanceError('SESSION_NOT_ELIGIBLE');
      }

      const refresh = generateRefreshToken();
      await this.repository.createRefreshToken(tx, {
        id: randomUUID(),
        userId: parsed.userId,
        sessionId: session.id,
        tokenHash: refresh.tokenHash,
        expiresAt: refreshExpiresAt,
        revokedAt: null,
        replacedBy: null,
        createdAt: now,
      });

      const signed = await this.signer.sign({
        userId: parsed.userId,
        sessionId: session.id,
        now,
      });

      return this.credentials(signed, refresh.token, refreshExpiresAt);
    };
    if (tx !== undefined) {
      return run(tx);
    }
    return this.repository.transaction(run);
  }

  async rotateRefreshToken(presentedToken: unknown): Promise<IssuedCredentials> {
    const token = canonicalRefreshToken(presentedToken);
    if (token === null) {
      invalidToken();
    }
    const tokenHash = hashRefreshToken(token);
    const now = this.currentTime();

    let outcome: RotationOutcome;
    try {
      outcome = await this.repository.transaction((tx) =>
        this.rotateInTransaction(tx, tokenHash, now),
      );
    } catch (error) {
      if (!(error instanceof RotationConflictError)) {
        throw error;
      }
      const conflict = await this.repository.transaction((tx) =>
        this.resolveConflict(tx, tokenHash, now),
      );
      if (conflict === 'reuse') {
        reuseDetected();
      }
      invalidToken();
    }

    if (outcome.kind === 'success') {
      return outcome.credentials;
    }
    if (outcome.kind === 'reuse') {
      reuseDetected();
    }
    invalidToken();
  }

  private parseVerifiedIdentity(input: VerifiedIdentityInput): {
    readonly userId: string;
    readonly authMethod: IssuanceAuthMethod;
    readonly userAgent?: string;
    readonly ipHash?: string;
    readonly sessionId?: string;
  } {
    if (typeof input !== 'object' || input === null) {
      throw new CredentialIssuanceError('INVALID_VERIFIED_IDENTITY');
    }
    const userId = canonicalUuid(input.userId);
    if (userId === null || userId !== input.userId) {
      throw new CredentialIssuanceError('INVALID_VERIFIED_IDENTITY');
    }
    if (!AUTH_METHODS.includes(input.authMethod)) {
      throw new CredentialIssuanceError('INVALID_VERIFIED_IDENTITY');
    }
    if (
      input.userAgent !== undefined &&
      (typeof input.userAgent !== 'string' ||
        input.userAgent.length > MAX_USER_AGENT_LENGTH)
    ) {
      throw new CredentialIssuanceError('INVALID_VERIFIED_IDENTITY');
    }
    if (
      input.ipHash !== undefined &&
      (typeof input.ipHash !== 'string' ||
        input.ipHash.length > MAX_IP_HASH_LENGTH)
    ) {
      throw new CredentialIssuanceError('INVALID_VERIFIED_IDENTITY');
    }
    let sessionId: string | undefined;
    if (input.sessionId !== undefined) {
      const canonical = canonicalUuid(input.sessionId);
      if (canonical === null || canonical !== input.sessionId) {
        throw new CredentialIssuanceError('INVALID_VERIFIED_IDENTITY');
      }
      sessionId = canonical;
    }
    return {
      userId,
      authMethod: input.authMethod,
      ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
      ...(input.ipHash === undefined ? {} : { ipHash: input.ipHash }),
      ...(sessionId === undefined ? {} : { sessionId }),
    };
  }

  private async rotateInTransaction(
    tx: Prisma.TransactionClient,
    tokenHash: string,
    now: Date,
  ): Promise<RotationOutcome> {
    const row = await this.repository.findRefreshToken(tx, tokenHash);
    if (row === null) {
      return { kind: 'invalid' };
    }
    if (!constantTimeEqualHash(row.tokenHash, tokenHash)) {
      return { kind: 'invalid' };
    }
    if (row.userId !== row.session.userId || row.sessionId !== row.session.id) {
      return { kind: 'invalid' };
    }
    if (!this.isActiveUser(row)) {
      return { kind: 'invalid' };
    }

    if (row.replacedBy !== null) {
      await this.repository.revokeSessionFamily(tx, row.userId, row.sessionId, now);
      return { kind: 'reuse' };
    }
    if (row.revokedAt !== null) {
      return { kind: 'invalid' };
    }
    if (row.session.revokedAt !== null) {
      return { kind: 'invalid' };
    }
    if (
      !Number.isFinite(row.session.expiresAt.getTime()) ||
      row.session.expiresAt.getTime() <= now.getTime()
    ) {
      return { kind: 'invalid' };
    }
    if (
      !Number.isFinite(row.expiresAt.getTime()) ||
      row.expiresAt.getTime() <= now.getTime()
    ) {
      return { kind: 'invalid' };
    }

    const locked = await this.repository.lockActiveSession(
      tx,
      row.sessionId,
      row.userId,
      now,
    );
    if (!locked) {
      return { kind: 'invalid' };
    }

    const refreshExpiresAt = refreshTokenExpiry(now, row.session.expiresAt);
    if (refreshExpiresAt.getTime() <= now.getTime()) {
      return { kind: 'invalid' };
    }

    const successor = generateRefreshToken();
    const successorId = randomUUID();
    await this.repository.createRefreshToken(tx, {
      id: successorId,
      userId: row.userId,
      sessionId: row.sessionId,
      tokenHash: successor.tokenHash,
      expiresAt: refreshExpiresAt,
      revokedAt: null,
      replacedBy: null,
      createdAt: now,
    });

    const consumed = await this.repository.consumeRefreshToken(tx, {
      id: row.id,
      userId: row.userId,
      sessionId: row.sessionId,
      tokenHash,
      replacedBy: successorId,
      now,
    });
    if (!consumed) {
      throw new RotationConflictError();
    }

    const signed = await this.signer.sign({
      userId: row.userId,
      sessionId: row.sessionId,
      now,
    });
    return {
      kind: 'success',
      credentials: this.credentials(signed, successor.token, refreshExpiresAt),
    };
  }

  private async resolveConflict(
    tx: Prisma.TransactionClient,
    tokenHash: string,
    now: Date,
  ): Promise<'reuse' | 'invalid'> {
    const row = await this.repository.findRefreshToken(tx, tokenHash);
    if (row === null) {
      return 'invalid';
    }
    if (!constantTimeEqualHash(row.tokenHash, tokenHash)) {
      return 'invalid';
    }
    if (row.userId !== row.session.userId || row.sessionId !== row.session.id) {
      return 'invalid';
    }
    if (!this.isActiveUser(row)) {
      return 'invalid';
    }
    if (row.replacedBy !== null) {
      await this.repository.revokeSessionFamily(tx, row.userId, row.sessionId, now);
      return 'reuse';
    }
    return 'invalid';
  }

  private isActiveUser(row: RefreshTokenLookupRow): boolean {
    const user = row.session.user;
    return (
      user.id === row.userId &&
      user.status === 'active' &&
      user.deletedAt === null
    );
  }

  private credentials(
    signed: SignedAccessToken,
    refreshToken: string,
    refreshTokenExpiresAt: Date,
  ): IssuedCredentials {
    return Object.freeze({
      accessToken: signed.token,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: signed.expiresIn,
      accessTokenExpiresAt: signed.expiresAt,
      refreshTokenExpiresAt,
    });
  }

  private currentTime(): Date {
    const now = this.clock();
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
      throw new Error('Invalid clock value.');
    }
    return now;
  }
}
