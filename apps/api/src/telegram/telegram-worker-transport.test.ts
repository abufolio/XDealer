import { describe, expect, it, vi } from 'vitest';

import { TelegramWorkerService } from './telegram-worker.service.js';
import { MockTelegramBotApiTransport } from './telegram-bot-api.transport.js';
import type { TelegramInboxRepository } from './telegram-inbox.repository.js';
import type { TelegramChatRepository } from './telegram-chat.repository.js';
import type { TelegramInboxRow } from './telegram-inbox.repository.js';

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

function makeInbox(row: TelegramInboxRow) {
  return {
    claimNext: vi.fn().mockResolvedValue(row),
    reclaimExpired: vi.fn().mockResolvedValue(null),
    findById: vi.fn().mockResolvedValue(row),
    completeWithDomain: vi.fn().mockImplementation(async (_fence, domainMutation) => domainMutation({}, {})),
    fail: vi.fn().mockResolvedValue(true),
    ignore: vi.fn().mockResolvedValue(true),
    scheduleRetry: vi.fn().mockResolvedValue(true),
  } as unknown as TelegramInboxRepository;
}

describe('telegram worker transport dispatch', () => {
  it('sends after successful processing', async () => {
    const row = baseRow();
    const inbox = makeInbox(row);
    const transport = new MockTelegramBotApiTransport();
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      workerId: 'worker-1',
      handler: async () => ({ replyIntent: { kind: 'sendMessage', request: { chatId: 42, text: 'hi' } } }),
      transport,
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('processed');
    expect(transport.calls).toHaveLength(1);
    expect(transport.calls[0]?.method).toBe('sendMessage');
  });

  it('answers callback query after successful processing', async () => {
    const row = baseRow({
      updateType: 'callback_query',
      eventType: 'callback.language',
      callbackQueryId: 'cb-1',
      payload: { kind: 'language_callback', language: 'ru' } as never,
    });
    const inbox = makeInbox(row);
    const transport = new MockTelegramBotApiTransport();
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      workerId: 'worker-1',
      handler: async () => ({ replyIntent: { kind: 'answerCallbackQuery', request: { callbackQueryId: 'cb-1' } } }),
      transport,
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('processed');
    expect(transport.calls[0]?.method).toBe('answerCallbackQuery');
  });

  it('does not send after failed transaction', async () => {
    const row = baseRow();
    const inbox = makeInbox(row);
    (inbox as unknown as TelegramInboxRepository).completeWithDomain = vi.fn().mockRejectedValue(new Error('boom'));
    const transport = new MockTelegramBotApiTransport();
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      workerId: 'worker-1',
      handler: async () => ({ replyIntent: { kind: 'sendMessage', request: { chatId: 42, text: 'hi' } } }),
      transport,
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).not.toBe('processed');
    expect(transport.calls).toHaveLength(0);
  });

  it('does not send after stale fencing', async () => {
    const row = baseRow();
    const inbox = makeInbox(row);
    (inbox as unknown as TelegramInboxRepository).completeWithDomain = vi.fn().mockRejectedValue(Object.assign(new Error('lost'), { name: 'TelegramLeaseLostError' }));
    const transport = new MockTelegramBotApiTransport();
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      workerId: 'worker-1',
      handler: async () => ({ replyIntent: { kind: 'sendMessage', request: { chatId: 42, text: 'hi' } } }),
      transport,
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('lease_lost');
    expect(transport.calls).toHaveLength(0);
  });

  it('does not resend on transport exception', async () => {
    const row = baseRow();
    const inbox = makeInbox(row);
    const transport = new MockTelegramBotApiTransport();
    transport.enqueueResult({ outcome: 'ambiguous', reasonCode: 'timeout' });
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      workerId: 'worker-1',
      handler: async () => ({ replyIntent: { kind: 'sendMessage', request: { chatId: 42, text: 'hi' } } }),
      transport,
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('processed');
    expect(transport.calls).toHaveLength(1);
  });

  it('prefers transport over legacy callback when both configured', async () => {
    const row = baseRow();
    const inbox = makeInbox(row);
    const transport = new MockTelegramBotApiTransport();
    const legacy = vi.fn().mockResolvedValue(undefined);
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      workerId: 'worker-1',
      handler: async () => ({ replyIntent: { kind: 'sendMessage', request: { chatId: 42, text: 'hi' } } }),
      transport,
      postCommitReply: legacy,
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('processed');
    expect(transport.calls).toHaveLength(1);
    expect(legacy).not.toHaveBeenCalled();
  });

  it('calls legacy callback when no transport', async () => {
    const row = baseRow();
    const inbox = makeInbox(row);
    const legacy = vi.fn().mockResolvedValue(undefined);
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      workerId: 'worker-1',
      handler: async () => undefined,
      postCommitReply: legacy,
      jitter: () => 0,
    });
    const result = await worker.runOnce();
    expect(result.kind).toBe('processed');
    expect(legacy).toHaveBeenCalledOnce();
  });
});