import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { SignJWT } from 'jose';

import { CLOCK, type Clock } from '../common/clock.js';
import { canonicalUuid } from '../common/uuid.js';
import {
  ACCESS_TOKEN_ALG,
  ACCESS_TOKEN_TTL_SECONDS,
  ACCESS_TOKEN_TYP,
} from './access-token-contract.js';
import { ACCESS_TOKEN_KEYRING, type AccessTokenKeyring } from './access-token-keyring.js';

export interface SignAccessTokenInput {
  readonly userId: string;
  readonly sessionId: string;
  readonly now?: Date;
}

export interface SignedAccessToken {
  readonly token: string;
  readonly expiresIn: number;
  readonly issuedAt: Date;
  readonly expiresAt: Date;
  readonly jti: string;
}

/**
 * Internal Q-19 access-token signer.
 *
 * Uses only the active `kid` and private key from the trusted keyring. Claims
 * are fixed: `iss`, `aud`, `sub`, `sid`, `client_id`, `iat`, `exp`, `jti`.
 * No role, permission, company or profile data is put in the token.
 */
@Injectable()
export class AccessTokenSigner {
  constructor(
    @Inject(ACCESS_TOKEN_KEYRING) private readonly keyring: AccessTokenKeyring,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async sign(input: SignAccessTokenInput): Promise<SignedAccessToken> {
    if (
      !this.keyring.configured ||
      this.keyring.privateKey === undefined ||
      this.keyring.activeKid === undefined
    ) {
      throw new Error('Access-token signing is not configured.');
    }

    const userId = canonicalUuid(input?.userId);
    const sessionId = canonicalUuid(input?.sessionId);
    if (userId === null || sessionId === null) {
      throw new Error('Signing requires canonical user and session ids.');
    }

    const now = input.now ?? this.clock();
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
      throw new Error('Invalid clock value.');
    }
    const iat = Math.floor(now.getTime() / 1000);
    if (!Number.isSafeInteger(iat) || iat < 0) {
      throw new Error('Invalid token issue time.');
    }
    const exp = iat + ACCESS_TOKEN_TTL_SECONDS;
    const jti = randomUUID();

    const token = await new SignJWT({
      sub: userId,
      sid: sessionId,
      client_id: this.keyring.clientId,
      jti,
    })
      .setProtectedHeader({
        alg: ACCESS_TOKEN_ALG,
        typ: ACCESS_TOKEN_TYP,
        kid: this.keyring.activeKid,
      })
      .setIssuer(this.keyring.issuer)
      .setAudience(this.keyring.audience)
      .setIssuedAt(iat)
      .setExpirationTime(exp)
      .sign(this.keyring.privateKey);

    return Object.freeze({
      token,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      issuedAt: new Date(iat * 1000),
      expiresAt: new Date(exp * 1000),
      jti,
    });
  }
}
