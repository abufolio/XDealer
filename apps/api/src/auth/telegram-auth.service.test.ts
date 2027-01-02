import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { TelegramAuthService } from './telegram-auth.service.js';

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    phone: '+998901234567',
    browserBindingHash: 'a'.repeat(64),
    telegramChatId: 1n,
    telegramUserId: 1n,
    status: 'verified',
    expiresAt: new Date(Date.now() + 60_000),
    consumedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('TelegramAuthService', () => {
  it('creates a challenge and stores a hashed browser binding', async () => {
    const tx = {} as any;
    const repository = {
      transaction: vi.fn(async (fn: (tx: any) => Promise<unknown>) => fn(tx)),
      create: vi.fn(async () => undefined),
      findById: vi.fn(),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      markFailed: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn(async () => ({ accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresIn: 900 })) };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as any, credentials as any, audit as any, () => new Date());

    const result = await service.createChallenge({
      phone: '+998901234567',
      bindingHash: 'a'.repeat(64),
    });

    expect(result.challengeId).toMatch(/^[0-9a-f-]{36}$/);
    expect(result.expiresIn).toBe(300);
    expect(result.botDeepLink).toContain('start=auth_');
    expect(repository.create).toHaveBeenCalled();
  });

  it('rejects status polling with the wrong browser binding', async () => {
    const row = makeRow({ browserBindingHash: 'b'.repeat(64) });
    const repository = {
      transaction: vi.fn(async (fn: (tx: any) => Promise<unknown>) => fn({} as any)),
      create: vi.fn(),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      markFailed: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as any, credentials as any, audit as any, () => new Date());

    await expect(service.getStatus(row.id, 'a'.repeat(64))).rejects.toThrow();
  });

  it('completes only once', async () => {
    const row = makeRow();
    const repository = {
      transaction: vi.fn(async (fn: (tx: any) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'user-1', status: 'active', deletedAt: null, telegramId: 1n })), update: vi.fn(async () => ({})) } } as any)),
      create: vi.fn(),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn()
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(0),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      markFailed: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn(async () => ({ accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresIn: 900 })) };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as any, credentials as any, audit as any, () => new Date());

    const first = await service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) });
    expect(first.accessToken).toBe('a');

    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) })).rejects.toThrow();
  });

  it('rejects completion with the wrong browser binding', async () => {
    const row = makeRow({ browserBindingHash: 'b'.repeat(64) });
    const repository = {
      transaction: vi.fn(async (fn: (tx: any) => Promise<unknown>) => fn({} as any)),
      create: vi.fn(),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      markFailed: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as any, credentials as any, audit as any, () => new Date());

    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) })).rejects.toThrow();
  });

  it('rejects expired challenges', async () => {
    const row = makeRow({ expiresAt: new Date(Date.now() - 60_000), status: 'expired' });
    const repository = {
      transaction: vi.fn(async (fn: (tx: any) => Promise<unknown>) => fn({} as any)),
      create: vi.fn(),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 1),
      consume: vi.fn(),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      markFailed: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as any, credentials as any, audit as any, () => new Date());

    await expect(service.getStatus(row.id, 'a'.repeat(64))).resolves.toMatchObject({ status: 'expired' });
    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) })).rejects.toThrow();
  });

  it('requires a previously attached Telegram identity before recording contact', async () => {
    const row = makeRow({ telegramUserId: null, telegramChatId: null });
    const repository = {
      transaction: vi.fn(async (fn: (tx: any) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => null) } } as any)),
      create: vi.fn(),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      markFailed: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as any, credentials as any, audit as any, () => new Date());

    await expect(service.recordContact({ challengeId: row.id, telegramUserId: 1n, telegramChatId: 1n, phoneHash: 'a'.repeat(64) })).rejects.toThrow();
    expect(repository.markFailed).toHaveBeenCalled();
  });

  it('rejects contact recording when Telegram identity conflicts', async () => {
    const row = makeRow({ telegramUserId: 2n, telegramChatId: 2n });
    const repository = {
      transaction: vi.fn(async (fn: (tx: any) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'existing-user' })) } } as any)),
      create: vi.fn(),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      markFailed: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as any, credentials as any, audit as any, () => new Date());

    await expect(service.recordContact({ challengeId: row.id, telegramUserId: 2n, telegramChatId: 2n, phoneHash: 'a'.repeat(64) })).rejects.toThrow();
    expect(repository.markFailed).toHaveBeenCalled();
  });

  it('allows returning users with the same Telegram ID to re-authenticate', async () => {
    const row = makeRow({ telegramUserId: 2n, telegramChatId: 2n, status: 'pending' });
    const repository = {
      transaction: vi.fn(async (fn: (tx: any) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'existing-user', phone: row.phone })) } } as any)),
      create: vi.fn(),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(),
      markContactReceived: vi.fn(async () => 1),
      markVerified: vi.fn(async () => 1),
      markFailed: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as any, credentials as any, audit as any, () => new Date());

    const phoneHash = createHash('sha256').update(row.phone).digest('hex');
    await expect(service.recordContact({ challengeId: row.id, telegramUserId: 2n, telegramChatId: 2n, phoneHash })).resolves.toBeUndefined();
    expect(repository.markFailed).not.toHaveBeenCalled();
  });

  it('supersedes previous pending challenges when attaching Telegram identity', async () => {
    const repository = {
      transaction: vi.fn(async (fn: (tx: any) => Promise<unknown>) => fn({} as any)),
      create: vi.fn(),
      findById: vi.fn(),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      markFailed: vi.fn(),
      attachTelegramIdentity: vi.fn(async () => 1),
      supersedePendingForTelegram: vi.fn(async () => 1),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as any, credentials as any, audit as any, () => new Date());

    await service.attachTelegramIdentity({ challengeId: '11111111-1111-4111-8111-111111111111', telegramUserId: 1n, telegramChatId: 1n });
    expect(repository.supersedePendingForTelegram).toHaveBeenCalled();
    expect(repository.attachTelegramIdentity).toHaveBeenCalled();
  });
});