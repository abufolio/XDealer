import 'reflect-metadata';

import { generateKeyPairSync } from 'node:crypto';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';

import { systemClock } from '../common/clock.js';
import { generateRefreshToken, hashRefreshToken } from './refresh-token.crypto.js';
import { CredentialIssuanceService } from './credential-issuance.service.js';
import { RefreshTokenRepository } from './refresh-token.repository.js';
import { SessionRepository } from './session.repository.js';
import { SessionService } from './session.service.js';
import { AccessTokenSigner } from './access-token.signer.js';
import { createAccessTokenKeyring } from './access-token-keyring.js';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

function makeClient(): PrismaClient {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 4 });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

const pair = generateKeyPairSync('ed25519');
const privatePem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
const publicPem = pair.publicKey.export({ type: 'spki', format: 'pem' }) as string;

let keyringPromise: ReturnType<typeof createAccessTokenKeyring>;

beforeAll(async () => {
  keyringPromise = createAccessTokenKeyring({
    issuer: 'xdealer-api',
    audience: 'xdealer-api',
    clientId: 'xdealer-web',
    activeKid: 'kid-1',
    privateKeyPem: privatePem,
    publicKeys: [{ kid: 'kid-1', publicKeyPem: publicPem }],
  });
});

describe('refresh-token PostgreSQL integration', () => {
  let prisma: PrismaClient;
  let prismaA: PrismaClient;
  let prismaB: PrismaClient;

  let keyring: Awaited<ReturnType<typeof createAccessTokenKeyring>>;
  let service: CredentialIssuanceService;
  let serviceA: CredentialIssuanceService;
  let serviceB: CredentialIssuanceService;
  let sessionServiceA: SessionService;
  let sessionServiceB: SessionService;

  beforeAll(async () => {
    keyring = await keyringPromise;
    prisma = makeClient();
    prismaA = makeClient();
    prismaB = makeClient();

    const repo = new RefreshTokenRepository(prisma as never);
    const signer = new AccessTokenSigner(keyring, systemClock);
    service = new CredentialIssuanceService(repo, signer, keyring, systemClock);

    const repoA = new RefreshTokenRepository(prismaA as never);
    const signerA = new AccessTokenSigner(keyring, systemClock);
    serviceA = new CredentialIssuanceService(repoA, signerA, keyring, systemClock);
    const sessionRepoA = new SessionRepository(prismaA as never);
    sessionServiceA = new SessionService(sessionRepoA, systemClock);

    const repoB = new RefreshTokenRepository(prismaB as never);
    const signerB = new AccessTokenSigner(keyring, systemClock);
    serviceB = new CredentialIssuanceService(repoB, signerB, keyring, systemClock);
    const sessionRepoB = new SessionRepository(prismaB as never);
    sessionServiceB = new SessionService(sessionRepoB, systemClock);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await prismaA.$disconnect();
    await prismaB.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "refresh_tokens", "user_sessions", "users" CASCADE');
  });

  async function seedUser(userId: string) {
    await prisma.user.create({
      data: {
        id: userId,
        phone: '+998900000000',
        fullName: 'Test User',
        status: 'active',
        preferredLanguage: 'uz-Latn',
      },
    });
  }

  it('rotates a refresh token sequentially and links successor', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    await seedUser(userId);
    const issued = await service.issueForVerifiedIdentity({ userId, authMethod: 'password' });
    const rotated = await service.rotateRefreshToken(issued.refreshToken);
    expect(rotated.refreshToken).not.toBe(issued.refreshToken);

    const oldHash = hashRefreshToken(issued.refreshToken);
    const newHash = hashRefreshToken(rotated.refreshToken);
    const oldRow = await prisma.refreshToken.findUnique({ where: { tokenHash: oldHash } });
    const newRow = await prisma.refreshToken.findUnique({ where: { tokenHash: newHash } });
    expect(oldRow).not.toBeNull();
    expect(newRow).not.toBeNull();
    expect(oldRow?.revokedAt).not.toBeNull();
    expect(oldRow?.replacedBy).toBe(newRow?.id);
    expect(newRow?.revokedAt).toBeNull();

    await expect(service.rotateRefreshToken(issued.refreshToken)).rejects.toBeTruthy();
  });

  it('detects reuse, revokes session and all tokens', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    await seedUser(userId);
    const issued = await service.issueForVerifiedIdentity({ userId, authMethod: 'password' });
    const rotated = await service.rotateRefreshToken(issued.refreshToken);

    await expect(service.rotateRefreshToken(issued.refreshToken)).rejects.toBeTruthy();

    const session = await prisma.userSession.findFirst({ where: { userId } });
    expect(session?.revokedAt).not.toBeNull();

    const activeTokens = await prisma.refreshToken.count({ where: { userId, revokedAt: null } });
    expect(activeTokens).toBe(0);

    await expect(service.rotateRefreshToken(rotated.refreshToken)).rejects.toBeTruthy();
  });

  it('allows exactly one of two concurrent rotations and reports reuse for the other', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    for (let i = 0; i < 20; i++) {
      await prisma.$executeRawUnsafe('TRUNCATE TABLE "refresh_tokens", "user_sessions", "users" CASCADE');
      await seedUser(userId);
      const issued = await service.issueForVerifiedIdentity({ userId, authMethod: 'password' });

      const outcomes = await Promise.allSettled([
        serviceA.rotateRefreshToken(issued.refreshToken),
        serviceB.rotateRefreshToken(issued.refreshToken),
      ]);

      const successes = outcomes.filter((outcome) => outcome.status === 'fulfilled');
      const failures = outcomes.filter((outcome) => outcome.status === 'rejected');
      expect(successes).toHaveLength(1);
      expect(failures).toHaveLength(1);

      const success = successes[0] as PromiseFulfilledResult<{ refreshToken: string }>;
      const failure = failures[0] as PromiseRejectedResult;
      expect(success.value.refreshToken).not.toBe(issued.refreshToken);

      const error = failure.reason as { status?: number; getResponse?: () => unknown };
      expect(error.status).toBe(401);
      expect(error.getResponse?.()).toMatchObject({ code: 'AUTH_REFRESH_REUSE' });

      const oldRow = await prisma.refreshToken.findUnique({
        where: { tokenHash: hashRefreshToken(issued.refreshToken) },
      });
      expect(oldRow).not.toBeNull();
      expect(oldRow?.replacedBy).toEqual(expect.any(String));

      const session = await prisma.userSession.findFirst({ where: { userId } });
      const activeTokens = await prisma.refreshToken.count({ where: { userId, revokedAt: null } });
      expect(activeTokens).toBe(0);
      // Reuse detection revokes the whole session family when a duplicate is observed.
      expect(session).not.toBeNull();
      expect(session?.revokedAt).toEqual(expect.any(Date));
    }
  });

  it('rolls back refresh consumption when a later step fails', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    await seedUser(userId);
    const issued = await service.issueForVerifiedIdentity({ userId, authMethod: 'password' });

    const throwingSigner = {
      sign: async () => {
        throw new Error('controlled failure');
      },
    };
    const repo = new RefreshTokenRepository(prisma as never);
    const failingService = new CredentialIssuanceService(repo, throwingSigner as never, keyring, systemClock);

    await expect(failingService.rotateRefreshToken(issued.refreshToken)).rejects.toBeTruthy();

    const oldHash = hashRefreshToken(issued.refreshToken);
    const oldRow = await prisma.refreshToken.findUnique({ where: { tokenHash: oldHash } });
    expect(oldRow?.revokedAt).toBeNull();
    expect(oldRow?.replacedBy).toBeNull();
    const tokenCount = await prisma.refreshToken.count({ where: { userId } });
    expect(tokenCount).toBe(1);
  });

  it('rejects expired refresh token', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    await seedUser(userId);
    const issued = await service.issueForVerifiedIdentity({ userId, authMethod: 'password' });
    const oldHash = hashRefreshToken(issued.refreshToken);
    await prisma.refreshToken.update({ where: { tokenHash: oldHash }, data: { expiresAt: new Date(Date.now() - 1000) } });

    await expect(service.rotateRefreshToken(issued.refreshToken)).rejects.toBeTruthy();
  });

  it('rejects session past absolute expiry', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    await seedUser(userId);
    const issued = await service.issueForVerifiedIdentity({ userId, authMethod: 'password' });
    const session = await prisma.userSession.findFirst({ where: { userId } });
    await prisma.userSession.update({ where: { id: session!.id }, data: { expiresAt: new Date(Date.now() - 1000) } });

    await expect(service.rotateRefreshToken(issued.refreshToken)).rejects.toBeTruthy();
  });

  it('rejects revoked session', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    await seedUser(userId);
    const issued = await service.issueForVerifiedIdentity({ userId, authMethod: 'password' });
    const session = await prisma.userSession.findFirst({ where: { userId } });
    await prisma.userSession.update({ where: { id: session!.id }, data: { revokedAt: new Date() } });

    await expect(service.rotateRefreshToken(issued.refreshToken)).rejects.toBeTruthy();
  });

  it('rejects cross-user ownership mismatch', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    const otherUserId = '99999999-9999-4999-8999-999999999999';
    await seedUser(userId);
    await prisma.user.create({
      data: { id: otherUserId, phone: '+998900000001', fullName: 'Other', status: 'active', preferredLanguage: 'uz-Latn' },
    });
    const refresh = generateRefreshToken();
    const sessionId = '22222222-2222-4222-8222-222222222222';
    await prisma.userSession.create({
      data: {
        id: sessionId,
        userId: otherUserId,
        authMethod: 'password',
        createdAt: new Date(),
        lastSeenAt: new Date(),
        expiresAt: new Date(Date.now() + 100000),
        revokedAt: null,
      },
    });
    // The composite foreign key prevents a token from being attached to another
    // user's session; attempting it fails at the database boundary.
    await expect(
      prisma.refreshToken.create({
        data: {
          id: '33333333-3333-4333-8333-333333333333',
          userId,
          sessionId,
          tokenHash: refresh.tokenHash,
          expiresAt: new Date(Date.now() + 100000),
          revokedAt: null,
          replacedBy: null,
          createdAt: new Date(),
        },
      }),
    ).rejects.toBeTruthy();
  });

  it('keeps multiple sessions for one user independent', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    await seedUser(userId);
    const first = await service.issueForVerifiedIdentity({ userId, authMethod: 'password' });
    const second = await service.issueForVerifiedIdentity({ userId, authMethod: 'password' });

    const rotatedFirst = await service.rotateRefreshToken(first.refreshToken);
    expect(rotatedFirst.refreshToken).not.toBe(first.refreshToken);

    // Second session token still rotates successfully.
    const rotatedSecond = await service.rotateRefreshToken(second.refreshToken);
    expect(rotatedSecond.refreshToken).not.toBe(second.refreshToken);
  });

  it('refresh versus logout leaves final state revoked', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    for (let i = 0; i < 10; i++) {
      await prisma.$executeRawUnsafe('TRUNCATE TABLE "refresh_tokens", "user_sessions", "users" CASCADE');
      await seedUser(userId);
      const issued = await service.issueForVerifiedIdentity({ userId, authMethod: 'password' });

      await Promise.allSettled([
        serviceA.rotateRefreshToken(issued.refreshToken),
        sessionServiceA.logoutCurrentSession(userId, (await prisma.userSession.findFirst({ where: { userId } }))!.id),
      ]);

      const session = await prisma.userSession.findFirst({ where: { userId } });
      const activeTokens = await prisma.refreshToken.count({ where: { userId, revokedAt: null } });
      expect(session?.revokedAt).not.toBeNull();
      expect(activeTokens).toBe(0);
    }
  });

  it('refresh versus logout-all revokes every session and token', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    for (let i = 0; i < 5; i++) {
      await prisma.$executeRawUnsafe('TRUNCATE TABLE "refresh_tokens", "user_sessions", "users" CASCADE');
      await seedUser(userId);
      const first = await service.issueForVerifiedIdentity({ userId, authMethod: 'password' });
      const second = await service.issueForVerifiedIdentity({ userId, authMethod: 'password' });

      await Promise.allSettled([
        serviceA.rotateRefreshToken(first.refreshToken),
        sessionServiceB.revokeAllSessions(userId),
      ]);

      const sessions = await prisma.userSession.findMany({ where: { userId } });
      const activeTokens = await prisma.refreshToken.count({ where: { userId, revokedAt: null } });
      expect(sessions.every((s) => s.revokedAt !== null)).toBe(true);
      expect(activeTokens).toBe(0);
      // second token also cannot issue
      await expect(service.rotateRefreshToken(second.refreshToken)).rejects.toBeTruthy();
    }
  });
});