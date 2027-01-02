import { describe, expect, it } from 'vitest';

import { validateStoredEvent } from './telegram-worker-event.js';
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

describe('telegram worker event validation', () => {
  it('validates a command start event', () => {
    const event = validateStoredEvent(baseRow());
    expect(event.kind).toBe('command.start');
  });

  it('validates an auth contact event', () => {
    const event = validateStoredEvent(
      baseRow({
        updateType: 'message',
        eventType: 'auth.contact',
        payload: { kind: 'auth_contact', phone_hash: 'a'.repeat(64) },
      }),
    );
    expect(event.kind).toBe('auth.contact');
    if (event.kind === 'auth.contact') {
      expect(event.phoneHash).toBe('a'.repeat(64));
    }
  });

  it('validates a language callback', () => {
    const event = validateStoredEvent(
      baseRow({
        updateType: 'callback_query',
        eventType: 'callback.language',
        payload: { kind: 'language_callback', language: 'ru' },
        callbackQueryId: 'cb-1',
      }),
    );
    expect(event.kind).toBe('callback.language');
  });

  it('rejects invalid schema version', () => {
    expect(() => validateStoredEvent(baseRow({ schemaVersion: 2 }))).toThrow();
  });

  it('rejects identity mismatch', () => {
    expect(() => validateStoredEvent(baseRow({ telegramChatId: 99n }))).toThrow();
  });

  it('rejects linking disabled payload duplication', () => {
    expect(() =>
      validateStoredEvent(
        baseRow({
          updateType: 'callback_query',
          eventType: 'callback.language',
          payload: { kind: 'language_callback', language: 'ru', callbackQueryId: 'x' },
          callbackQueryId: 'cb-1',
        }),
      ),
    ).toThrow();
  });
});