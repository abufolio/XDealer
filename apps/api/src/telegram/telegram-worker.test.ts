import { describe, expect, it, vi } from 'vitest';

import { TelegramWorkerService } from './telegram-worker.service.js';
import type { TelegramInboxRepository } from './telegram-inbox.repository.js';
import type { TelegramChatRepository } from './telegram-chat.repository.js';
import type { TelegramInboxRow } from './telegram-inbox.repository.js';
import { classifyWorkerError, TelegramWorkerRetryableError } from './telegram-failure-classifier.js';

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
    renewLease: vi.fn().mockResolvedValue(true),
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
    const chat = {
      findByTelegramChatId: vi.fn().mockResolvedValue({ telegramUserId: 42n, language: 'ru' }),
    } as unknown as TelegramChatRepository;
    const sendMessage = vi.fn().mockResolvedValue({ outcome: 'message_sent', messageId: 1 });
    const handler = vi.fn();
    const worker = new TelegramWorkerService(inbox, chat, {
      workerId: 'worker-1', handler, transport: { sendMessage, answerCallbackQuery: vi.fn() },
    });
    expect((await worker.runOnce()).kind).toBe('ignored');
    expect(handler).not.toHaveBeenCalled();
    expect(inbox.ignore).toHaveBeenCalledBefore(sendMessage);
    expect(sendMessage).toHaveBeenCalledWith({ chatId: 42, text: 'Привязка аккаунта пока недоступна.' });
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
    expect((await first).kind).toBe('idle');
  });
});

describe('audit regression cases', () => {
  it('stops before mutation after failed renewal', async () => {
    const { inbox } = makeInbox({ renewLease: vi.fn().mockResolvedValue(false) });
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      workerId: 'worker-1', handler: async () => undefined,
    });
    expect((await worker.runOnce()).kind).toBe('lease_lost');
    expect(inbox.completeWithDomain).not.toHaveBeenCalled();
    expect(inbox.fail).not.toHaveBeenCalled();
  });

  it.each(['P2024', 'P2034', '40001', '40P01', '55P03', 'P2028'])('retries %s under the fence', async code => {
    const error = Object.assign(new Error('Cannot execute on an expired transaction'), { code });
    const { inbox } = makeInbox({ completeWithDomain: vi.fn().mockRejectedValue(error) });
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      workerId: 'worker-1', handler: async () => undefined, jitter: () => 0,
    });
    expect((await worker.runOnce()).kind).toBe('retry_scheduled');
    expect(inbox.scheduleRetry).toHaveBeenCalledExactlyOnceWith({
      id: baseRow().id, leaseOwner: 'worker-1', fencingToken: 7n,
      delaySeconds: 2, errorCode: 'telegram_processing_failed',
    });
    expect(inbox.fail).not.toHaveBeenCalled();
  });

  it('does not replay uncertain commits or treat arbitrary P2028 errors as timeouts', () => {
    expect(classifyWorkerError({ code: 'P2034', commitOutcome: 'uncertain' })).toBe('uncertain_commit');
    expect(classifyWorkerError({ code: 'P2010', meta: { code: '40P01' } })).toBe('retryable_transaction');
    expect(classifyWorkerError({ code: 'P2028' })).toBe('unexpected');
  });

  it.each(['processed', 'processing'])('reconciles unknown commit with %s', async status => {
    const { inbox } = makeInbox({
      completeWithDomain: vi.fn(async (_fence, mutate) => {
        await mutate({}, {});
        throw new Error('commit result lost');
      }),
      findById: vi.fn().mockResolvedValue({ status }),
    });
    const postCommitReply = vi.fn();
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      handler: async () => undefined, postCommitReply,
    });
    expect((await worker.runOnce()).kind).toBe(status === 'processed' ? status : 'uncertain_commit');
    expect(inbox.findById).toHaveBeenCalledOnce();
    expect(inbox.scheduleRetry).not.toHaveBeenCalled();
    expect(inbox.fail).not.toHaveBeenCalled();
    expect(postCommitReply).not.toHaveBeenCalled();
  });

  it('caps transaction retries on claim five even with a skewed host clock', async () => {
    const row = baseRow({ attemptCount: 5, leaseExpiresAt: new Date(0) });
    const { inbox } = makeInbox({
      claimNext: vi.fn().mockResolvedValue(row),
      completeWithDomain: vi.fn().mockRejectedValue({ code: 'P2034' }),
    });
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      handler: async () => undefined,
    });
    expect(await worker.runOnce()).toEqual({ kind: 'failed', errorCode: 'telegram_processing_failed' });
    expect(inbox.renewLease).toHaveBeenCalledExactlyOnceWith({
      id: row.id, leaseOwner: row.leaseOwner, fencingToken: row.fencingToken,
    });
    expect(inbox.renewLease).toHaveBeenCalledBefore(vi.mocked(inbox.completeWithDomain));
    expect(inbox.scheduleRetry).not.toHaveBeenCalled();
  });

  it.each([true, false])('keeps linking disabled when ignore succeeds=%s', async ok => {
    const row = baseRow({
      eventType: 'command.start.link',
      payload: { kind: 'start_link', challenge_token_hash: 'a'.repeat(64) },
    });
    const { inbox } = makeInbox({
      claimNext: vi.fn().mockResolvedValue(row),
      ignore: vi.fn().mockResolvedValue(ok),
    });
    const chat = { findByTelegramChatId: vi.fn().mockResolvedValue(null) } as unknown as TelegramChatRepository;
    const sendMessage = vi.fn().mockRejectedValue(new Error('offline'));
    const worker = new TelegramWorkerService(inbox, chat, {
      handler: vi.fn(), transport: { sendMessage, answerCallbackQuery: vi.fn() },
    });
    expect((await worker.runOnce()).kind).toBe(ok ? 'ignored' : 'lease_lost');
    expect(sendMessage).toHaveBeenCalledTimes(ok ? 1 : 0);
    if (ok) expect(sendMessage).toHaveBeenCalledWith({ chatId: 42, text: 'Hozircha hisobni bog‘lab bo‘lmaydi.' });
    expect(inbox.completeWithDomain).not.toHaveBeenCalled();
    expect(inbox.scheduleRetry).not.toHaveBeenCalled();
    expect(inbox.fail).not.toHaveBeenCalled();
  });

  it.each([
    ['none', 'callback_answered', 0, 0],
    ['answerThenSend', 'rejected', 1, 0],
    ['answerThenSend', 'permanent_failure', 1, 0],
    ['answerThenSend', 'callback_answered', 1, 1],
    ['answerThenSend', 'rate_limited', 1, 0],
    ['answerThenSend', 'ambiguous', 1, 0],
    ['answerThenSend', 'throws', 1, 0],
  ] as const)('dispatches %s after commit with %s', async (kind, outcome, answers, sends) => {
    const { inbox } = makeInbox({
      completeWithDomain: vi.fn().mockResolvedValue({
        replyPlan: { kind, callback: { callbackQueryId: 'a' }, message: { chatId: 42, text: 'ok' } },
      }),
    });
    const postCommitReply = vi.fn();
    const answerCallbackQuery = vi.fn().mockResolvedValue({ outcome });
    if (outcome === 'throws') answerCallbackQuery.mockRejectedValue(new Error('offline'));
    const sendMessage = vi.fn().mockResolvedValue({ outcome: 'message_sent', messageId: 1 });
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      workerId: 'worker-1', handler: async () => undefined, postCommitReply,
      transport: { answerCallbackQuery, sendMessage },
    });
    expect((await worker.runOnce()).kind).toBe('processed');
    expect(answerCallbackQuery).toHaveBeenCalledTimes(answers);
    expect(sendMessage).toHaveBeenCalledTimes(sends);
    if (sends) expect(answerCallbackQuery).toHaveBeenCalledBefore(sendMessage);
    expect(postCommitReply).not.toHaveBeenCalled();
    expect(inbox.scheduleRetry).not.toHaveBeenCalled();
  });
});

describe('Phase 1B.6 controlled transaction outcomes', () => {
  it.each(['failed', 'ignored', 'reclaimed', 'unavailable'])(
    'does not replay an uncertain write when reconciliation sees %s', async state => {
      const findById = state === 'unavailable'
        ? vi.fn().mockRejectedValue(new Error('connection refused'))
        : vi.fn().mockResolvedValue(state === 'reclaimed'
          ? baseRow({ leaseOwner: 'other', fencingToken: 8n })
          : { status: state });
      const { inbox } = makeInbox({
        findById, completeWithDomain: vi.fn().mockRejectedValue({ commitOutcome: 'uncertain', code: '40001' }),
      });
      const postCommitReply = vi.fn();
      const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
        handler: vi.fn(), postCommitReply,
      });
      expect((await worker.runOnce()).kind).toBe('uncertain_commit');
      expect(findById).toHaveBeenCalledExactlyOnceWith(baseRow().id);
      expect(inbox.scheduleRetry).not.toHaveBeenCalled();
      expect(inbox.fail).not.toHaveBeenCalled();
      expect(inbox.ignore).not.toHaveBeenCalled();
      expect(postCommitReply).not.toHaveBeenCalled();
    },
  );

  it('retains the original fence through delayed acquisition and a confirmed rollback', async () => {
    let release!: () => void;
    const acquired = new Promise<void>(resolve => { release = resolve; });
    let enter!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const { inbox } = makeInbox({
      completeWithDomain: vi.fn(async () => {
        enter();
        await acquired;
        throw Object.assign(new Error('driver diagnostic'), { commitOutcome: 'rolled_back' });
      }),
      scheduleRetry: vi.fn().mockResolvedValue(false),
    });
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      handler: vi.fn(), jitter: () => 0,
    });
    const run = worker.runOnce();
    await entered;
    try {
      expect(inbox.renewLease).toHaveBeenCalledOnce();
      expect(inbox.scheduleRetry).not.toHaveBeenCalled();
      expect((await worker.runOnce()).kind).toBe('busy');
    } finally {
      release();
    }
    expect((await run).kind).toBe('lease_lost');
    expect(inbox.scheduleRetry).toHaveBeenCalledExactlyOnceWith({
      id: baseRow().id, leaseOwner: 'worker-1', fencingToken: 7n,
      delaySeconds: 2, errorCode: 'telegram_processing_failed',
    });
    expect(inbox.fail).not.toHaveBeenCalled();
  });

  it('recovers an abandoned claim after a renewal outage without charging another retry', async () => {
    const { inbox } = makeInbox({
      renewLease: vi.fn().mockRejectedValueOnce(new Error('connection refused')).mockResolvedValue(true),
      reclaimExpired: vi.fn().mockResolvedValue(baseRow({ attemptCount: 2, fencingToken: 8n })),
    });
    const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, {
      workerId: 'worker-1', handler: vi.fn(),
    });
    expect(await worker.runOnce()).toEqual({ kind: 'infrastructure_error' });
    expect(inbox.completeWithDomain).not.toHaveBeenCalled();
    expect(await worker.runOnce()).toEqual({ kind: 'processed', reclaimed: true });
    expect(inbox.completeWithDomain).toHaveBeenCalledExactlyOnceWith({
      id: baseRow().id, leaseOwner: 'worker-1', fencingToken: 8n,
    }, expect.any(Function));
    expect(inbox.scheduleRetry).not.toHaveBeenCalled();
    expect(inbox.fail).not.toHaveBeenCalled();
  });
});

it.each([
  [undefined, 'Client has encountered a connection error and is not queryable'],
  ['57P01', 'terminating connection due to administrator command'],
  ['55000', 'database "synthetic" is not currently accepting connections'],
])('reconciles PostgreSQL unavailability %s without failing the claim', async (originalCode, message) => {
  const error = Object.assign(new Error(message), {
    code: 'P2010', meta: { driverAdapterError: { cause: { originalCode } } },
  });
  const { inbox } = makeInbox({ completeWithDomain: vi.fn().mockRejectedValue(error) });
  const worker = new TelegramWorkerService(inbox, {} as TelegramChatRepository, { handler: vi.fn() });
  expect((await worker.runOnce()).kind).toBe('infrastructure_error');
  expect(inbox.findById).toHaveBeenCalledExactlyOnceWith(baseRow().id);
  expect(inbox.fail).not.toHaveBeenCalled();
  expect(inbox.scheduleRetry).not.toHaveBeenCalled();
  expect(classifyWorkerError(Object.assign(error, { commitOutcome: 'uncertain' }))).toBe('uncertain_commit');
});

it('does not treat unrelated prerequisite state errors as connection outages', () => {
  expect(classifyWorkerError(Object.assign(new Error('object unavailable'), { code: '55000' }))).toBe('unexpected');
});
