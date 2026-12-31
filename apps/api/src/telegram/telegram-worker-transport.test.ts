import { describe, expect, it, vi } from 'vitest';

import { createTelegramCommandHandler } from './telegram-command-handler.js';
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
    renewLease: vi.fn().mockResolvedValue(true),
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
    expect(result.kind).toBe('failed');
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

  it('does not resend on ambiguous transport result', async () => {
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
describe.each(['sendMessage', 'answerCallbackQuery', 'answerThenSend'] as const)('%s dispatch', kind => {
  it.each(['success', 'rate_limited', 'ambiguous', 'throws'])('handles %s without replay', async outcome => {
    const inbox = makeInbox(baseRow());
    const message = { chatId: 42, text: 'hello' };
    const callback = { callbackQueryId: 'cb-1' };
    const sendMessage = vi.fn().mockResolvedValue({ outcome: 'message_sent', messageId: 1 });
    const answerCallbackQuery = vi.fn().mockResolvedValue({ outcome: 'callback_answered' });
    const last = kind === 'answerCallbackQuery' ? answerCallbackQuery : sendMessage;
    if (outcome === 'throws') last.mockRejectedValue(new Error('offline'));
    else if (outcome !== 'success') last.mockResolvedValue({ outcome });
    const postCommitReply = vi.fn();
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      handler: async () => ({ replyPlan: { kind, message, callback } }),
      transport: { sendMessage, answerCallbackQuery }, postCommitReply,
    });
    expect((await worker.runOnce()).kind).toBe('processed');
    expect(sendMessage).toHaveBeenCalledTimes(kind === 'answerCallbackQuery' ? 0 : 1);
    expect(answerCallbackQuery).toHaveBeenCalledTimes(kind === 'sendMessage' ? 0 : 1);
    if (kind !== 'answerCallbackQuery') expect(sendMessage).toHaveBeenCalledWith(message);
    if (kind !== 'sendMessage') expect(answerCallbackQuery).toHaveBeenCalledWith(callback);
    if (kind === 'answerThenSend') expect(answerCallbackQuery).toHaveBeenCalledBefore(sendMessage);
    expect(postCommitReply).not.toHaveBeenCalled();
    expect(inbox.scheduleRetry).not.toHaveBeenCalled();
    expect(inbox.fail).not.toHaveBeenCalled();
  });
});

it('dispatches real handler plans across repeated lost acknowledgements', async () => {
  const row = baseRow({
    updateType: 'callback_query', eventType: 'callback.language', callbackQueryId: 'cb',
    payload: { kind: 'language_callback', language: 'ru' },
  });
  const inbox = makeInbox(row);
  const transport = new MockTelegramBotApiTransport();
  const chat = {
    applyLanguagePreference: vi.fn().mockResolvedValue({ applied: true, changed: true }),
  } as unknown as TelegramChatRepository;
  const handler = createTelegramCommandHandler(chat);
  const legacy = vi.fn();
  const worker = new TelegramWorkerService(inbox, chat, { transport, handler, postCommitReply: legacy });
  for (let n = 0; n < 12; n++) {
    const callbackQueryId = 'cb-' + n;
    vi.mocked(inbox.claimNext).mockResolvedValueOnce({ ...row, updateId: BigInt(n + 1), callbackQueryId });
    transport.enqueueResult({ outcome: 'ambiguous', reasonCode: 'timeout' });
    expect((await worker.runOnce()).kind).toBe('processed');
    expect(transport.calls[n]).toEqual({ method: 'answerCallbackQuery', request: { callbackQueryId } });
  }
  expect(transport.calls).toHaveLength(12);
  expect(chat.applyLanguagePreference).toHaveBeenCalledTimes(12);
  expect(inbox.scheduleRetry).not.toHaveBeenCalled();
  expect(legacy).not.toHaveBeenCalled();
});

it('withholds a real command reply until the completion promise resolves', async () => {
  const inbox = makeInbox(baseRow({ eventType: 'command.help', payload: { kind: 'command', command: 'help' } }));
  const transport = new MockTelegramBotApiTransport();
  const chat = {
    recordInteraction: vi.fn().mockResolvedValue({ language: 'ru', botStartedAt: null }),
  } as unknown as TelegramChatRepository;
  let ready!: () => void;
  let commit!: () => void;
  const planned = new Promise<void>(resolve => { ready = resolve; });
  const completion = new Promise<void>(resolve => { commit = resolve; });
  vi.mocked(inbox.completeWithDomain).mockImplementation(async (_fence, mutate) => {
    const plan = await mutate({} as Parameters<typeof mutate>[0], {} as Parameters<typeof mutate>[1]);
    ready();
    await completion;
    return plan;
  });
  const worker = new TelegramWorkerService(inbox, chat, {
    handler: createTelegramCommandHandler(chat), transport,
  });
  const running = worker.runOnce();
  await planned;
  try {
    expect(chat.recordInteraction).toHaveBeenCalledOnce();
    expect(transport.calls).toHaveLength(0);
  } finally {
    commit();
    await running;
  }
  expect((await running).kind).toBe('processed');
  expect(transport.calls).toEqual([{
    method: 'sendMessage', request: { chatId: 42, text: expect.stringContaining('Помощь') },
  }]);
});
