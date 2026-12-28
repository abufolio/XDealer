import { describe, it, expect, vi } from 'vitest';

import { DEFAULT_TELEGRAM_POLLER_CONFIG } from './telegram-poller.types.js';
import { TELEGRAM_LEASE_SECONDS } from './telegram-repository.shared.js';
import { TelegramChatRepository } from './telegram-chat.repository.js';
import { TelegramInboxRepository } from './telegram-inbox.repository.js';
import { TelegramRepositoryValidationError } from './telegram-repository.shared.js';

const noDb = {
  $queryRaw: () => {
    throw new Error('database must not be called for invalid input');
  },
  $transaction: () => {
    throw new Error('database must not be called for invalid input');
  },
};

describe('Telegram repository input validation without a database', () => {
  const inbox = new TelegramInboxRepository(noDb as never);
  const chats = new TelegramChatRepository(noDb as never);
  const validEvent = {
    updateId: 100,
    updateType: 'message',
    schemaVersion: 1,
    eventType: 'command.start',
    telegramUserId: 100,
    chatId: 100,
    payload: { kind: 'command', command: 'start' },
  };
  const validFence = {
    id: '10000000-0000-4000-8000-000000000001',
    leaseOwner: 'worker-a',
    fencingToken: 1n,
  };

  it('rejects a raw Telegram Update shape and unsupported normalized events before DB access', async () => {
    await expect(inbox.acceptUpdate({ update_id: 1, message: { text: '/start' } })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.acceptUpdate({ ...validEvent, schemaVersion: 2 })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.acceptUpdate({ ...validEvent, updateId: 0 })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.acceptUpdate({ ...validEvent, updateId: Number.MAX_SAFE_INTEGER + 1 })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.acceptUpdate({ ...validEvent, eventType: 'callback.language', updateType: 'message' })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.acceptUpdate({ ...validEvent, payload: { kind: 'command', command: 'help' } })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.acceptUpdate({ ...validEvent, eventType: 'command.start.link', payload: { kind: 'start_link', challengeTokenHash: 'not-a-hash' } })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.acceptUpdate({ ...validEvent, telegramUserId: 99 })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    const callback = {
      updateId: 101,
      updateType: 'callback_query',
      schemaVersion: 1,
      eventType: 'callback.language',
      telegramUserId: 100,
      chatId: 100,
      payload: { kind: 'language_callback', language: 'ru', callbackQueryId: 'cb-1' },
    };
    await expect(inbox.acceptUpdate({ ...callback, telegramUserId: 99 })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.acceptUpdate({ ...callback, chatId: 99 })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
  });

  it('rejects invalid ignored input, fences, retry delays and error codes before DB access', async () => {
    await expect(inbox.acceptIgnoredUpdate({ updateId: null, reason: 'unsupported_message' })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.acceptIgnoredUpdate({ updateId: 1, reason: 'unknown_reason' })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.acceptIgnoredUpdate({ updateId: -1, reason: 'unsupported_message' })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.renewLease({ ...validFence, fencingToken: 0n })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.complete({ ...validFence, leaseOwner: 'bad owner' })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.scheduleRetry({ ...validFence, delaySeconds: 0, errorCode: 'retryable' })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.scheduleRetry({ ...validFence, delaySeconds: 2, errorCode: 'Provider error body' })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.fail({ ...validFence, errorCode: '' })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.ignore({ ...validFence, reasonCode: 'unsupported_message_extra' as never })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.finalizeExhausted(101)).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.cleanupTerminal(0)).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(inbox.completeWithDomain({ ...validFence, id: 'not-a-uuid' }, async () => 1)).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
  });

  it('rejects invalid chat identities, unguarded language mutations and cleanup batch sizes before DB access', async () => {
    await expect(chats.ensurePrivateChat({ telegramChatId: 10, telegramUserId: 11 })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(chats.ensurePrivateChat({ telegramChatId: 0, telegramUserId: 0 })).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(chats.findByTelegramChatId(Number.MAX_SAFE_INTEGER + 1)).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    const source = {
      id: '10000000-0000-4000-8000-000000000002',
      updateId: 12n,
      updateType: 'callback_query',
      schemaVersion: 1,
      eventType: 'callback.language',
      telegramUserId: 10n,
      telegramChatId: 10n,
      callbackQueryId: 'cb-12',
      payload: { kind: 'language_callback', language: 'ru' },
      leaseOwner: 'worker-a',
      fencingToken: 1n,
    };
    await expect(
      chats.applyLanguagePreference(
        { telegramChatId: 10, telegramUserId: 10 },
        source,
        {} as never,
      ),
    ).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(
      chats.applyLanguagePreference(
        { telegramChatId: 10, telegramUserId: 10 },
        { ...source, updateId: 0n },
        {} as never,
      ),
    ).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
    await expect(chats.cleanupExpiredChats(101)).rejects.toBeInstanceOf(TelegramRepositoryValidationError);
  });
});

it('passes the approved acquisition and execution budgets to the transaction adapter', async () => {
  const $transaction = vi.fn().mockResolvedValue('adapter-result');
  const inbox = new TelegramInboxRepository({ $transaction } as unknown as ConstructorParameters<typeof TelegramInboxRepository>[0]);
  expect(await inbox.transaction(async () => 'unused')).toBe('adapter-result');
  expect($transaction).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
    isolationLevel: 'ReadCommitted', maxWait: 5000, timeout: 15000,
  });
  expect(TELEGRAM_LEASE_SECONDS).toBe(30);
  expect(DEFAULT_TELEGRAM_POLLER_CONFIG).toMatchObject({
    shutdownDrainMs: 30000, maxAttempts: 5, handlerProcessingTargetMs: 2000,
  });
});
