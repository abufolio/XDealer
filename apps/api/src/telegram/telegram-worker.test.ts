import { describe, expect, it, vi } from 'vitest';

import { TelegramWorkerService } from './telegram-worker.service.js';
import type { TelegramInboxRepository } from './telegram-inbox.repository.js';
import type { TelegramChatRepository } from './telegram-chat.repository.js';
import type { TelegramInboxRow } from './telegram-inbox.repository.js';
import { TelegramWorkerRetryableError } from './telegram-failure-classifier.js';

function baseRow(overrides: Partial<TelegramInboxRow> = {}): TelegramInboxRow {
  return {
    id: '11111111-2222-4333-8444-555555555555',
    updateId: 1n,
    updateType: 'message',
    schemaVersion: 1,
    eventType: 'command.start',
    reasonCode: null,
    telegramUserId: 42n,
    telegramChatId: 42n,
    callbackQueryId: null,
    payload: { kind: 'command', command: 'start' },
    status: 'processing',
    attemptCount: 1,
    nextAttemptAt: null,
    leaseOwner: 'worker-1',
    leaseExpiresAt: new Date(Date.now() + 30000),
    fencingToken: 7n,
    receivedAt: new Date(),
    processingStartedAt: new Date(),
    terminalAt: null,
    lastErrorCode: null,
    ...overrides,
  };
}

function makeInbox(overrides: Record<string, unknown> = {}) {
  const row = baseRow();
  const inbox = {
    claimNext: vi.fn().mockResolvedValue(row),
    reclaimExpired: vi.fn().mockResolvedValue(null),
    findById: vi.fn().mockResolvedValue(row),
    completeWithDomain: vi.fn().mockResolvedValue(undefined),
    fail: vi.fn().mockResolvedValue(true),
    ignore: vi.fn().mockResolvedValue(true),
    scheduleRetry: vi.fn().mockResolvedValue(true),
    ...overrides,
  } as unknown as TelegramInboxRepository;
  return { inbox, row };
}

describe('telegram worker service', () => {
  it('does not claim when handler is missing', async () => {
    const inbox = {
      claimNext: vi.fn(),
      reclaimExpired: vi.fn(),
    } as unknown as TelegramInboxRepository;
    const chat = {} as TelegramChatRepository;
    const worker = new TelegramWorkerService(inbox, chat, { workerId: 'worker-1', jitter: () => 0 });
    const result = await worker.runOnce();
    expect(result.kind).toBe('idle');
    expect(inbox.claimNext).not.toHaveBeenCalled();
    expect(inbox.reclaimExpired).not.toHaveBeenCalled();
  });
  it('returns idle when no work', async () => {
    const { inbox } = makeInbox({ claimNext: vi.fn().mockResolvedValue(null), reclaimExpired: vi.fn().mockResolvedValue(null) });
    const chat = {} as TelegramChatRepository;
    const worker = new TelegramWorkerService(inbox, chat, { workerId: 'worker-1', jitter: () => 0, handler: async () => undefined });
    const result = await worker.runOnce();
    expect(result.kind).toBe('idle');
  });

  it('processes a claimed update', async () => {
    const { inbox } = makeInbox();
    const chat = {} as TelegramChatRepository;
    const worker = new TelegramWorkerService(inbox, chat, { workerId: 'worker-1', jitter: () => 0, handler: async () => undefined });
    const result = await worker.runOnce();
    expect(result.kind).toBe('processed');
  });

  it('schedules retry when handler throws retryable', async () => {
    const { inbox } = makeInbox({
      completeWithDomain: vi.fn().mockRejectedValue(new TelegramWorkerRetryableError('transient', 3)),
    });
    const chat = {} as TelegramChatRepository;
    const worker = new TelegramWorkerService(inbox, chat, { workerId: 'worker-1', jitter: () => 0, handler: async () => undefined });
    const result = await worker.runOnce();
    expect(result.kind).toBe('retry_scheduled');
  });

  it('ignores linking disabled events', async () => {
    const row = baseRow({
      updateType: 'message',
      eventType: 'command.start.link',
      payload: { kind: 'start_link', challenge_token_hash: 'a'.repeat(64) },
    });
    const inbox = {
      claimNext: vi.fn().mockResolvedValue(row),
      reclaimExpired: vi.fn().mockResolvedValue(null),
      findById: vi.fn().mockResolvedValue(row),
      completeWithDomain: vi.fn(),
      fail: vi.fn().mockResolvedValue(true),
      ignore: vi.fn().mockResolvedValue(true),
      scheduleRetry: vi.fn().mockResolvedValue(true),
    } as unknown as TelegramInboxRepository;
    const chat = {} as TelegramChatRepository;
    const worker = new TelegramWorkerService(inbox, chat, { workerId: 'worker-1', jitter: () => 0, handler: async () => undefined });
    const result = await worker.runOnce();
    expect(result.kind).toBe('ignored');
  });

  it('prevents concurrent runOnce', async () => {
    let resolveClaim: (value: unknown) => void = () => undefined;
    const claimPromise = new Promise((resolve) => {
      resolveClaim = resolve;
    });
    const inbox = {
      claimNext: vi.fn().mockReturnValue(claimPromise),
      reclaimExpired: vi.fn().mockResolvedValue(null),
      findById: vi.fn(),
      completeWithDomain: vi.fn(),
      fail: vi.fn(),
      ignore: vi.fn(),
      scheduleRetry: vi.fn(),
    } as unknown as TelegramInboxRepository;
    const chat = {} as TelegramChatRepository;
    const worker = new TelegramWorkerService(inbox, chat, { workerId: 'worker-1', jitter: () => 0, handler: async () => undefined });
    const first = worker.runOnce();
    const second = await worker.runOnce();
    expect(second.kind).toBe('busy');
    resolveClaim(null);
    await first;
  });
});