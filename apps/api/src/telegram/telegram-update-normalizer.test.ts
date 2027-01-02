import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { normalizeTelegramUpdate } from './telegram-update-normalizer.js';
import { TELEGRAM_SCHEMA_VERSION } from './telegram.types.js';

const VALID_TOKEN = 'A'.repeat(43);
const TOKEN_HASH = createHash('sha256').update(VALID_TOKEN, 'utf8').digest('hex');

const NONCANONICAL_TOKENS = [
  'A'.repeat(42) + 'B',
  `${'A'.repeat(43)}=`,
  'A'.repeat(42) + '+',
  'A'.repeat(42) + '/',
] as const;

describe('normalizeTelegramUpdate', () => {
  it('normalizes a private /start command', () => {
    const result = normalizeTelegramUpdate({
      update_id: 1,
      message: {
        from: { id: 42 },
        chat: { id: 42, type: 'private' },
        text: '/start',
      },
    });

    expect(result).toMatchObject({
      status: 'accepted',
      event: {
        updateId: 1,
        updateType: 'message',
        schemaVersion: TELEGRAM_SCHEMA_VERSION,
        eventType: 'command.start',
        telegramUserId: 42,
        chatId: 42,
        payload: { kind: 'command', command: 'start' },
      },
    });
  });

  it('normalizes /help and /settings', () => {
    for (const command of ['help', 'settings'] as const) {
      const result = normalizeTelegramUpdate({
        update_id: 2,
        message: {
          from: { id: 7 },
          chat: { id: 7, type: 'private' },
          text: `/${command}`,
        },
      });
      expect(result.status).toBe('accepted');
      if (result.status === 'accepted') {
        expect(result.event.eventType).toBe(`command.${command}`);
      }
    }
  });

  it('rejects commands with bot username suffixes', () => {
    const result = normalizeTelegramUpdate({
      update_id: 3,
      message: {
        from: { id: 7 },
        chat: { id: 7, type: 'private' },
        text: '/start@foreign_bot',
      },
    });

    expect(result).toMatchObject({
      status: 'ignored',
      reason: 'unsupported_command',
      updateId: 3,
    });
  });

  it('rejects malformed commands and extra arguments', () => {
    for (const text of ['/start now', '/help extra', '  /start', '/start  link_' + VALID_TOKEN]) {
      const result = normalizeTelegramUpdate({
        update_id: 4,
        message: {
          from: { id: 7 },
          chat: { id: 7, type: 'private' },
          text,
        },
      });
      expect(result.status).not.toBe('accepted');
    }
  });

  it('normalizes a canonical hash-only link token', () => {
    const result = normalizeTelegramUpdate({
      update_id: 5,
      message: {
        from: { id: 99 },
        chat: { id: 99, type: 'private' },
        text: `/start link_${VALID_TOKEN}`,
      },
    });

    expect(result.status).toBe('accepted');
    if (result.status === 'accepted' && result.event.eventType === 'command.start.link') {
      expect(result.event.payload).toEqual({
        kind: 'start_link',
        challengeTokenHash: TOKEN_HASH,
      });
      expect(JSON.stringify(result)).not.toContain(VALID_TOKEN);
    }
  });

  it('rejects malformed and noncanonical link tokens', () => {
    for (const token of ['short', 'bad-token!', ...NONCANONICAL_TOKENS]) {
      const result = normalizeTelegramUpdate({
        update_id: 6,
        message: {
          from: { id: 1 },
          chat: { id: 1, type: 'private' },
          text: `/start link_${token}`,
        },
      });
      expect(result).toMatchObject({
        status: 'rejected',
        code: 'TELEGRAM_LINK_TOKEN_INVALID',
        updateId: 6,
      });
    }
  });

  it('rejects non-ASCII whitespace separators in link commands', () => {
    for (const separator of ['\t', '\n', '\u00A0']) {
      const result = normalizeTelegramUpdate({
        update_id: 20,
        message: {
          from: { id: 1 },
          chat: { id: 1, type: 'private' },
          text: `/start${separator}link_${VALID_TOKEN}`,
        },
      });
      expect(result).toMatchObject({
        status: 'rejected',
        code: 'TELEGRAM_MALFORMED_MESSAGE',
        updateId: 20,
      });
    }
  });

  it('distinguishes ordinary unsupported messages from malformed supported commands', () => {
    const unsupported = normalizeTelegramUpdate({
      update_id: 21,
      message: {
        from: { id: 1 },
        chat: { id: 1, type: 'private' },
        text: '/hello',
      },
    });
    const malformed = normalizeTelegramUpdate({
      update_id: 21,
      message: {
        from: { id: 1 },
        chat: { id: 1, type: 'private' },
        text: '/start extra',
      },
    });

    expect(unsupported).toEqual({
      status: 'ignored',
      reason: 'unsupported_command',
      updateId: 21,
    });
    expect(malformed).toMatchObject({
      status: 'rejected',
      code: 'TELEGRAM_MALFORMED_MESSAGE',
      updateId: 21,
    });
  });

  it('ignores unsupported update types', () => {
    const result = normalizeTelegramUpdate({
      update_id: 7,
      edited_message: { text: 'hello' },
    });
    expect(result).toEqual({
      status: 'ignored',
      reason: 'unsupported_update_type',
      updateId: 7,
    });
  });

  it('rejects ambiguous top-level update combinations', () => {
    for (const input of [
      { update_id: 8, message: { from: { id: 1 }, chat: { id: 1, type: 'private' }, text: '/start' }, callback_query: { id: 'cb', from: { id: 1 }, data: 'lang:ru' } },
      { update_id: 8, message: { from: { id: 1 }, chat: { id: 1, type: 'private' }, text: '/start' }, my_chat_member: { chat: { id: 1, type: 'private' } } },
      { update_id: 8, callback_query: { id: 'cb', from: { id: 1 }, data: 'lang:ru' }, my_chat_member: { chat: { id: 1, type: 'private' } } },
    ]) {
      const result = normalizeTelegramUpdate(input);
      expect(result).toMatchObject({
        status: 'rejected',
        code: 'TELEGRAM_UNSUPPORTED_SHAPE',
        updateId: 8,
      });
    }
  });

  it('ignores group and channel interactions', () => {
    const result = normalizeTelegramUpdate({
      update_id: 9,
      message: {
        from: { id: 2 },
        chat: { id: -100, type: 'group' },
        text: '/start',
      },
    });
    expect(result).toEqual({
      status: 'ignored',
      reason: 'unsupported_chat_type',
      updateId: 9,
    });
  });

  it('rejects invalid update ids', () => {
    const result = normalizeTelegramUpdate({
      update_id: 1.5,
      message: {
        from: { id: 2 },
        chat: { id: 2, type: 'private' },
        text: '/start',
      },
    });
    expect(result).toMatchObject({
      status: 'rejected',
      code: 'TELEGRAM_UPDATE_ID_INVALID',
    });
  });

  it('rejects unsafe numeric identities', () => {
    const result = normalizeTelegramUpdate({
      update_id: 10,
      message: {
        from: { id: Number.MAX_SAFE_INTEGER + 1 },
        chat: { id: 2, type: 'private' },
        text: '/start',
      },
    });
    expect(result).toMatchObject({
      status: 'rejected',
      code: 'TELEGRAM_IDENTITY_INVALID',
    });
  });

  it('rejects oversized command text', () => {
    const result = normalizeTelegramUpdate({
      update_id: 11,
      message: {
        from: { id: 3 },
        chat: { id: 3, type: 'private' },
        text: `/${'a'.repeat(300)}`,
      },
    });
    expect(result).toMatchObject({
      status: 'rejected',
      code: 'TELEGRAM_COMMAND_TOO_LONG',
    });
  });

  it('normalizes approved language callbacks with callback query id', () => {
    const result = normalizeTelegramUpdate({
      update_id: 12,
      callback_query: {
        id: 'cb-1',
        from: { id: 11 },
        message: {
          chat: { id: 11, type: 'private' },
        },
        data: 'lang:ru',
      },
    });

    expect(result.status).toBe('accepted');
    if (result.status === 'accepted' && result.event.eventType === 'callback.language') {
      expect(result.event.payload).toEqual({
        kind: 'language_callback',
        language: 'ru',
        callbackQueryId: 'cb-1',
      });
    }
  });

  it('rejects callback queries without explicit private chat context', () => {
    const result = normalizeTelegramUpdate({
      update_id: 13,
      callback_query: {
        id: 'cb-2',
        from: { id: 12 },
        data: 'lang:ru',
      },
    });

    expect(result).toEqual({
      status: 'ignored',
      reason: 'unsupported_callback',
      updateId: 13,
    });
  });

  it('ignores inline-mode callbacks', () => {
    const result = normalizeTelegramUpdate({
      update_id: 14,
      callback_query: {
        id: 'cb-3',
        from: { id: 12 },
        data: 'lang:ru',
      },
    });

    expect(result).toEqual({
      status: 'ignored',
      reason: 'unsupported_callback',
      updateId: 14,
    });
  });

  it('rejects malformed callback queries', () => {
    const result = normalizeTelegramUpdate({
      update_id: 15,
      callback_query: {
        id: '',
        from: { id: 12 },
        message: { chat: { id: 12, type: 'private' } },
        data: 'lang:ru',
      },
    });

    expect(result).toMatchObject({
      status: 'rejected',
      code: 'TELEGRAM_MALFORMED_MESSAGE',
      updateId: 15,
    });
  });

  it('rejects callback identity mismatch', () => {
    const result = normalizeTelegramUpdate({
      update_id: 16,
      callback_query: {
        id: 'cb-4',
        from: { id: 12 },
        message: { chat: { id: 13, type: 'private' } },
        data: 'lang:ru',
      },
    });

    expect(result).toMatchObject({
      status: 'rejected',
      code: 'TELEGRAM_IDENTITY_INVALID',
      updateId: 16,
    });
  });

  it('rejects oversized callback data using UTF-8 byte length', () => {
    const result = normalizeTelegramUpdate({
      update_id: 17,
      callback_query: {
        id: 'cb-5',
        from: { id: 12 },
        message: { chat: { id: 12, type: 'private' } },
        data: '😀'.repeat(20),
      },
    });

    expect(result).toMatchObject({
      status: 'rejected',
      code: 'TELEGRAM_CALLBACK_TOO_LONG',
      updateId: 17,
    });
  });

  it('does not retain the original update object in accepted results', () => {
    const input = {
      update_id: 18,
      message: {
        from: { id: 13 },
        chat: { id: 13, type: 'private' },
        text: '/start',
      },
    };
    const result = normalizeTelegramUpdate(input);
    delete (input as Record<string, unknown>).update_id;
    expect(result.status).toBe('accepted');
  });

  it('does not expose the plaintext token in normalized output or errors', () => {
    const result = normalizeTelegramUpdate({
      update_id: 19,
      message: {
        from: { id: 1 },
        chat: { id: 1, type: 'private' },
        text: `/start link_${VALID_TOKEN}`,
      },
    });

    expect(JSON.stringify(result)).not.toContain(VALID_TOKEN);
  });
});
describe('Telegram auth challenge normalization', () => {
  const CHALLENGE_ID = '11111111-1111-4111-8111-111111111111';

  it('normalizes /start auth_<uuid>', () => {
    const result = normalizeTelegramUpdate({
      update_id: 200,
      message: {
        from: { id: 42 },
        chat: { id: 42, type: 'private' },
        text: `/start auth_${CHALLENGE_ID}`,
      },
    });
    expect(result.status).toBe('accepted');
    if (result.status === 'accepted') {
      expect(result.event.eventType).toBe('command.start.auth');
      expect(result.event.payload).toMatchObject({ kind: 'auth_start', challengeId: CHALLENGE_ID });
    }
  });

  it('rejects malformed auth challenge ids', () => {
    const result = normalizeTelegramUpdate({
      update_id: 201,
      message: {
        from: { id: 42 },
        chat: { id: 42, type: 'private' },
        text: '/start auth_not-a-uuid',
      },
    });
    expect(result).toMatchObject({ status: 'rejected', code: 'TELEGRAM_MALFORMED_MESSAGE' });
  });

  it('normalizes a contact message with a phone hash', () => {
    const result = normalizeTelegramUpdate({
      update_id: 202,
      message: {
        from: { id: 42 },
        chat: { id: 42, type: 'private' },
        contact: { user_id: 42, phone_number: '+998901234567' },
      },
    });
    expect(result.status).toBe('accepted');
    if (result.status === 'accepted') {
      expect(result.event.eventType).toBe('auth.contact');
      expect(result.event.payload).toMatchObject({ kind: 'auth_contact' });
      expect((result.event.payload as { phoneHash: string }).phoneHash).toHaveLength(64);
    }
  });

  it('rejects contact messages from another user', () => {
    const result = normalizeTelegramUpdate({
      update_id: 203,
      message: {
        from: { id: 42 },
        chat: { id: 42, type: 'private' },
        contact: { user_id: 7, phone_number: '+998901234567' },
      },
    });
    expect(result).toMatchObject({ status: 'rejected', code: 'TELEGRAM_IDENTITY_INVALID' });
  });
});

describe('callback identifier NUL handling', () => {
  it('rejects escaped NUL callback identifiers', () => {
    const result = normalizeTelegramUpdate({
      update_id: 100,
      callback_query: {
        id: 'cb\u0000id',
        from: { id: 12 },
        message: { chat: { id: 12, type: 'private' } },
        data: 'lang:ru',
      },
    });

    expect(result).toMatchObject({
      status: 'rejected',
      code: 'TELEGRAM_MALFORMED_MESSAGE',
      updateId: 100,
    });
  });

  it('accepts ordinary valid callback identifiers', () => {
    const result = normalizeTelegramUpdate({
      update_id: 101,
      callback_query: {
        id: 'cb-ordinary-id',
        from: { id: 12 },
        message: { chat: { id: 12, type: 'private' } },
        data: 'lang:ru',
      },
    });

    expect(result).toMatchObject({ status: 'accepted' });
  });
});
