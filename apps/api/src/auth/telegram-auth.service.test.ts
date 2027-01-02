import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { TelegramAuthService } from './telegram-auth.service.js';
import { RateLimitedException } from '../common/rate-limit.exception.js';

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
    const tx = {} as never;
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx)),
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
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());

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
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({} as never)),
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
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());

    await expect(service.getStatus(row.id, 'a'.repeat(64))).rejects.toThrow();
  });

  it('completes only once', async () => {
    const row = makeRow();
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'user-1', status: 'active', deletedAt: null, telegramId: 1n })), updateMany: vi.fn(async () => ({ count: 1 })) } } as never)),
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
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());

    const first = await service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) });
    expect(first.accessToken).toBe('a');

    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) })).rejects.toThrow();
  });

  it('rejects completion with the wrong browser binding', async () => {
    const row = makeRow({ browserBindingHash: 'b'.repeat(64) });
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({} as never)),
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
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());

    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) })).rejects.toThrow();
  });

  it('rejects expired challenges', async () => {
    const row = makeRow({ expiresAt: new Date(Date.now() - 60_000), status: 'expired' });
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({} as never)),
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
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());

    await expect(service.getStatus(row.id, 'a'.repeat(64))).resolves.toMatchObject({ status: 'expired' });
    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) })).rejects.toThrow();
  });

  it('requires a previously attached Telegram identity before recording contact', async () => {
    const row = makeRow({ telegramUserId: null, telegramChatId: null });
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => null) } } as never)),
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
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());

    await expect(service.recordContact({ challengeId: row.id, telegramUserId: 1n, telegramChatId: 1n, phoneHash: 'a'.repeat(64) })).rejects.toThrow();
    expect(repository.markFailed).toHaveBeenCalled();
  });

  it('rejects contact recording when Telegram identity conflicts', async () => {
    const row = makeRow({ telegramUserId: 2n, telegramChatId: 2n });
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'existing-user' })) } } as never)),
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
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());

    await expect(service.recordContact({ challengeId: row.id, telegramUserId: 2n, telegramChatId: 2n, phoneHash: 'a'.repeat(64) })).rejects.toThrow();
    expect(repository.markFailed).toHaveBeenCalled();
  });

  it('allows returning users with the same Telegram ID to re-authenticate', async () => {
    const row = makeRow({ telegramUserId: 2n, telegramChatId: 2n, status: 'pending' });
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'existing-user', phone: row.phone })) } } as never)),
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
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());

    const phoneHash = createHash('sha256').update(row.phone).digest('hex');
    await expect(service.recordContact({ challengeId: row.id, telegramUserId: 2n, telegramChatId: 2n, phoneHash })).resolves.toBeUndefined();
    expect(repository.markFailed).not.toHaveBeenCalled();
  });

  it('supersedes previous pending challenges when attaching Telegram identity', async () => {
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({} as never)),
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
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());

    await service.attachTelegramIdentity({ challengeId: '11111111-1111-4111-8111-111111111111', telegramUserId: 1n, telegramChatId: 1n });
    expect(repository.supersedePendingForTelegram).toHaveBeenCalled();
    expect(repository.attachTelegramIdentity).toHaveBeenCalled();
  });

  it('persists a failed state when an account is inactive', async () => {
    const row = makeRow();
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'user-1', status: 'inactive', deletedAt: null, telegramId: 1n })) } } as never)),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(),
      markFailed: vi.fn(async () => 1),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());
    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) })).rejects.toThrow();
    expect(repository.markFailed).toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalled();
    expect(credentials.issueForVerifiedIdentity).not.toHaveBeenCalled();
  });

  it('persists a failed state when an account is suspended', async () => {
    const row = makeRow();
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'user-1', status: 'suspended', deletedAt: null, telegramId: 1n })) } } as never)),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(),
      markFailed: vi.fn(async () => 1),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());
    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) })).rejects.toThrow();
    expect(repository.markFailed).toHaveBeenCalled();
  });

  it('rejects a deleted account and requires OTP-based registration', async () => {
    const row = makeRow();
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'user-1', status: 'active', deletedAt: new Date(), telegramId: 1n })) } } as never)),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(),
      markFailed: vi.fn(async () => 1),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());
    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) })).rejects.toThrow();
    expect(repository.markFailed).toHaveBeenCalled();
  });

  it('uses an active account when an older deleted account exists', async () => {
    const row = makeRow();
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'active-user', status: 'active', deletedAt: null, telegramId: 1n })), updateMany } } as never)),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(async () => 1),
      markFailed: vi.fn(async () => 0),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn(async () => ({ accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresIn: 900 })) };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());
    const result = await service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) });
    expect(result.accessToken).toBe('a');
    expect(credentials.issueForVerifiedIdentity).toHaveBeenCalledWith(expect.objectContaining({ userId: 'active-user' }), expect.anything());
  });

  it('rejects completion without creating a user when consumption fails', async () => {
    const row = makeRow();
    const create = vi.fn(async () => ({}));
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => null), create, updateMany: vi.fn(async () => ({ count: 1 })) } } as never)),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(async () => 0),
      markFailed: vi.fn(async () => 0),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());
    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64), fullName: 'Test User' })).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects completion without creating a user on a cross-account conflict', async () => {
    const row = makeRow();
    const create = vi.fn(async () => ({}));
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({
        user: {
          findFirst: vi.fn(async (args: unknown) => (((args as { where?: { telegramId?: unknown } } | null)?.where?.telegramId !== undefined) ? { id: 'other-user' } : null)),
          create,
          updateMany: vi.fn(async () => ({ count: 1 })),
        },
      } as never)),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(async () => 1),
      markFailed: vi.fn(async () => 1),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());
    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64), fullName: 'Test User' })).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
    expect(repository.markFailed).toHaveBeenCalled();
  });

  it('rejects an existing user with a different Telegram ID', async () => {
    const row = makeRow();
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'user-1', status: 'active', deletedAt: null, telegramId: 2n })), updateMany: vi.fn(async () => ({ count: 1 })) } } as never)),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(async () => 1),
      markFailed: vi.fn(async () => 1),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());
    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) })).rejects.toThrow();
    expect(repository.markFailed).toHaveBeenCalled();
  });

  it('allows the same Telegram identity to re-authenticate', async () => {
    const row = makeRow();
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'user-1', status: 'active', deletedAt: null, telegramId: 1n })), updateMany } } as never)),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(async () => 1),
      markFailed: vi.fn(async () => 0),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn(async () => ({ accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresIn: 900 })) };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());
    const result = await service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) });
    expect(result.accessToken).toBe('a');
    expect(repository.markFailed).not.toHaveBeenCalled();
  });

  it('rejects when a conditional identity update affects zero rows', async () => {
    const row = makeRow();
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'user-1', status: 'active', deletedAt: null, telegramId: null })), updateMany: vi.fn(async () => ({ count: 0 })) } } as never)),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(async () => 1),
      markFailed: vi.fn(async () => 1),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());
    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) })).rejects.toThrow();
    expect(repository.markFailed).toHaveBeenCalled();
  });

  it('preserves a terminal challenge on invalid completion', async () => {
    const row = makeRow({ status: 'consumed' });
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({} as never)),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(),
      markFailed: vi.fn(),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());
    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) })).rejects.toThrow();
    expect(repository.consume).not.toHaveBeenCalled();
  });

  it('returns invalid for an expired challenge during completion', async () => {
    const row = makeRow({ expiresAt: new Date(Date.now() - 60_000), status: 'verified' });
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({} as never)),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 1),
      consume: vi.fn(),
      markFailed: vi.fn(),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());
    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) })).rejects.toThrow();
    expect(repository.expireStale).toHaveBeenCalled();
  });

  it('does not invalidate another challenge on an unrelated identity mismatch', async () => {
    const row = makeRow({ telegramUserId: 2n, telegramChatId: 2n });
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'existing-user' })) } } as never)),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(),
      markFailed: vi.fn(async () => 1),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());
    const phoneHash = (await import('node:crypto')).createHash('sha256').update(row.phone).digest('hex');
    await expect(service.recordContact({ challengeId: row.id, telegramUserId: 1n, telegramChatId: 1n, phoneHash })).rejects.toThrow();
    expect(repository.markFailed).toHaveBeenCalledWith(expect.anything(), row.id, expect.any(Date));
  });

  it('processes duplicate contact submissions idempotently', async () => {
    const row = makeRow({ status: 'verified' });
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'existing-user', phone: row.phone })) } } as never)),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(),
      markFailed: vi.fn(),
      markContactReceived: vi.fn(async () => 0),
      markVerified: vi.fn(async () => 0),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());
    const phoneHash = (await import('node:crypto')).createHash('sha256').update(row.phone).digest('hex');
    await expect(service.recordContact({ challengeId: row.id, telegramUserId: 1n, telegramChatId: 1n, phoneHash })).resolves.toBeUndefined();
    expect(repository.markFailed).not.toHaveBeenCalled();
  });

  it('rolls back user creation when credential issuance fails', async () => {
    const row = makeRow();
    const create = vi.fn(async () => ({}));
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => null), create, updateMany: vi.fn(async () => ({ count: 1 })) } } as never)),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(async () => 1),
      markFailed: vi.fn(async () => 0),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn(async () => { throw new Error('issuance failed'); }) };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());
    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64), fullName: 'Test User' })).rejects.toThrow('issuance failed');
    expect(create).toHaveBeenCalled();
  });

  it('records sanitized failure audit events without raw phone values', async () => {
    const row = makeRow();
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ user: { findFirst: vi.fn(async () => ({ id: 'user-1', status: 'inactive', deletedAt: null, telegramId: 1n })) } } as never)),
      findById: vi.fn(async () => row),
      expireStale: vi.fn(async () => 0),
      consume: vi.fn(),
      markFailed: vi.fn(async () => 1),
      markContactReceived: vi.fn(),
      markVerified: vi.fn(),
      attachTelegramIdentity: vi.fn(),
      supersedePendingForTelegram: vi.fn(async () => 0),
      findPendingByTelegram: vi.fn(),
    };
    const credentials = { issueForVerifiedIdentity: vi.fn() };
    const audit = { record: vi.fn(async () => undefined) };
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());
    await expect(service.complete({ challengeId: row.id, bindingHash: 'a'.repeat(64) })).rejects.toThrow();
    expect(audit.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ after: expect.objectContaining({ reason: 'inactive_or_deleted_account' }) }));
    const call = (audit.record.mock.calls as unknown as unknown[][])[0]?.[1];
    expect(JSON.stringify(call)).not.toContain(row.phone);
  });

  it('rate-limits repeated challenge creation for the same phone', async () => {
    const tx = {} as never;
    const repository = {
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(tx)),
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
    const service = new TelegramAuthService(repository as never, credentials as never, audit as never, () => new Date());

    for (let i = 0; i < 5; i += 1) {
      await service.createChallenge({ phone: '+998901234567', bindingHash: 'a'.repeat(64) });
    }
    await expect(
      service.createChallenge({ phone: '+998901234567', bindingHash: 'a'.repeat(64) }),
    ).rejects.toBeInstanceOf(RateLimitedException);
  });
});