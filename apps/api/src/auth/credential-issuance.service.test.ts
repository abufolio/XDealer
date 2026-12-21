import 'reflect-metadata';

import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { generateRefreshToken } from './refresh-token.crypto.js';
import { CredentialIssuanceService } from './credential-issuance.service.js';

const NOW = new Date('2026-12-21T12:00:00.000Z');

function makeService(row: { userId?: string } | null) {
  const repository = {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    transaction: vi.fn(async (op: any) => op(tx)),
    findRefreshToken: vi.fn(async () => row),
    lockActiveSession: vi.fn(async () => true),
    createRefreshToken: vi.fn(async (_tx: unknown, input: { id: string; expiresAt: Date }) => ({ id: input.id, expiresAt: input.expiresAt })),
    consumeRefreshToken: vi.fn(async () => true),
    revokeSessionFamily: vi.fn(async () => undefined),
    findActiveUser: vi.fn(async () => (row === null ? null : { id: row.userId })),
    findSessionForIssuance: vi.fn(async () => null),
    createSession: vi.fn(),
  };
  const tx = repository;
  const signer = { sign: vi.fn(async () => ({ token: 'access-token', expiresIn: 900, issuedAt: NOW, expiresAt: new Date(NOW.getTime() + 900000), jti: randomUUID() })) };
  const keyring = { configured: true };
  const service = new CredentialIssuanceService(repository as never, signer as never, keyring as never, () => NOW);
  return { service, repository, signer };
}

describe('CredentialIssuanceService', () => {
  it('rejects an invalid refresh token', async () => {
    const { service } = makeService(null);
    try { await service.rotateRefreshToken('not-a-token'); throw new Error('expected throw'); } catch (e) { expect((e as { getResponse(): { code: string } }).getResponse().code).toBe('AUTH_INVALID_TOKEN'); }
  });

  it('rejects a reused refresh token and revokes the session', async () => {
    const refresh = generateRefreshToken();
    const row = {
      id: 'token-1',
      userId: '11111111-1111-4111-8111-111111111111',
      sessionId: '22222222-2222-4222-8222-222222222222',
      tokenHash: refresh.tokenHash,
      expiresAt: new Date(NOW.getTime() + 1000),
      revokedAt: null,
      replacedBy: 'successor-id',
      session: {
        id: '22222222-2222-4222-8222-222222222222',
        userId: '11111111-1111-4111-8111-111111111111',
        revokedAt: null,
        expiresAt: new Date(NOW.getTime() + 100000),
        user: { id: '11111111-1111-4111-8111-111111111111', status: 'active', deletedAt: null },
      },
    };
    const { service, repository } = makeService(row);
    try { await service.rotateRefreshToken(refresh.token); throw new Error('expected throw'); } catch (e) { expect((e as { getResponse(): { code: string } }).getResponse().code).toBe('AUTH_REFRESH_REUSE'); }
    expect(repository.revokeSessionFamily).toHaveBeenCalled();
  });

  it('rotates a valid refresh token', async () => {
    const refresh = generateRefreshToken();
    const row = {
      id: 'token-1',
      userId: '11111111-1111-4111-8111-111111111111',
      sessionId: '22222222-2222-4222-8222-222222222222',
      tokenHash: refresh.tokenHash,
      expiresAt: new Date(NOW.getTime() + 100000),
      revokedAt: null,
      replacedBy: null,
      session: {
        id: '22222222-2222-4222-8222-222222222222',
        userId: '11111111-1111-4111-8111-111111111111',
        revokedAt: null,
        expiresAt: new Date(NOW.getTime() + 100000),
        user: { id: '11111111-1111-4111-8111-111111111111', status: 'active', deletedAt: null },
      },
    };
    const { service } = makeService(row);
    const result = await service.rotateRefreshToken(refresh.token);
    expect(result.accessToken).toBe('access-token');
    expect(result.refreshToken).not.toBe(refresh.token);
  });
});
