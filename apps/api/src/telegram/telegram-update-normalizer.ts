import { createHash } from 'node:crypto';

import type {
  TelegramErrorCode,
  TelegramIgnoredReason,
  TelegramLocale,
  TelegramNormalizationResult,
  TelegramNormalizedEvent,
} from './telegram.types.js';

const MAX_COMMAND_TEXT_LENGTH = 256;
const MAX_CALLBACK_DATA_LENGTH = 64;
const LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const LANGUAGE_CALLBACK_PATTERN = /^lang:(uz-Latn|ru)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readSafePositiveInteger(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    return undefined;
  }
  return value;
}

function readChat(value: unknown): { readonly id: number; readonly type: string } | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const rawId = value.id;
  const id =
    typeof rawId === 'number' && Number.isSafeInteger(rawId) ? rawId : undefined;
  const type = value.type;
  if (id === undefined || typeof type !== 'string' || type === '') {
    return undefined;
  }
  return { id, type };
}

function readUser(value: unknown): number | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  return readSafePositiveInteger(value.id);
}

function readText(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function rejected(
  code: TelegramErrorCode,
  updateId: number | null,
  message = 'Telegram update was rejected.',
): TelegramNormalizationResult {
  return {
    status: 'rejected',
    code,
    message,
    updateId,
  };
}

function ignored(
  reason: TelegramIgnoredReason,
  updateId: number | null,
): TelegramNormalizationResult {
  return {
    status: 'ignored',
    reason,
    updateId,
  };
}

function accepted(event: TelegramNormalizedEvent): TelegramNormalizationResult {
  return {
    status: 'accepted',
    event,
  };
}

function normalizeLanguage(locale: string): TelegramLocale {
  return locale === 'ru' ? 'ru' : 'uz-Latn';
}

function hashLinkToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function parseCommandPart(text: string): string[] {
  return text.trim().split(/\s+/u);
}

function normalizePrivateMessage(
  updateId: number,
  message: Record<string, unknown>,
): TelegramNormalizationResult {
  const chat = readChat(message.chat);
  if (chat === undefined) {
    return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
  }
  if (chat.type !== 'private') {
    return ignored('unsupported_chat_type', updateId);
  }

  const userId = readUser(message.from);
  if (userId === undefined) {
    return rejected('TELEGRAM_IDENTITY_INVALID', updateId);
  }
  if (userId !== chat.id) {
    // A private chat update must originate from the same Telegram user.
    return rejected('TELEGRAM_IDENTITY_INVALID', updateId);
  }

  const text = readText(message.text);
  if (text === undefined) {
    return ignored('unsupported_message', updateId);
  }
  if (text.length > MAX_COMMAND_TEXT_LENGTH) {
    return rejected('TELEGRAM_COMMAND_TOO_LONG', updateId);
  }

  const parts = parseCommandPart(text);
  const command = parts[0] ?? '';
  const baseCommand = command.split('@', 1)[0] ?? '';

  if (baseCommand === '/start') {
    if (parts.length === 1) {
      return accepted({
        updateId,
        updateType: 'message',
        schemaVersion: 1,
        eventType: 'command.start',
        telegramUserId: userId,
        chatId: chat.id,
        payload: { kind: 'command', command: 'start' },
      });
    }

    if (parts.length === 2) {
      const payload = parts[1];
      if (payload === undefined || !payload.startsWith('link_')) {
        return ignored('unsupported_command', updateId);
      }
      const token = payload.slice('link_'.length);
      if (!LINK_TOKEN_PATTERN.test(token)) {
        return rejected('TELEGRAM_LINK_TOKEN_INVALID', updateId);
      }
      return accepted({
        updateId,
        updateType: 'message',
        schemaVersion: 1,
        eventType: 'command.start.link',
        telegramUserId: userId,
        chatId: chat.id,
        payload: {
          kind: 'start_link',
          challengeTokenHash: hashLinkToken(token),
        },
      });
    }

    return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
  }

  if (baseCommand === '/help' && parts.length === 1) {
    return accepted({
      updateId,
      updateType: 'message',
      schemaVersion: 1,
      eventType: 'command.help',
      telegramUserId: userId,
      chatId: chat.id,
      payload: { kind: 'command', command: 'help' },
    });
  }

  if (baseCommand === '/settings' && parts.length === 1) {
    return accepted({
      updateId,
      updateType: 'message',
      schemaVersion: 1,
      eventType: 'command.settings',
      telegramUserId: userId,
      chatId: chat.id,
      payload: { kind: 'command', command: 'settings' },
    });
  }

  if (text.startsWith('/')) {
    return ignored('unsupported_command', updateId);
  }

  return ignored('unsupported_message', updateId);
}

function normalizeCallbackQuery(
  updateId: number,
  callbackQuery: Record<string, unknown>,
): TelegramNormalizationResult {
  const fromId = readUser(callbackQuery.from);
  if (fromId === undefined) {
    return rejected('TELEGRAM_IDENTITY_INVALID', updateId);
  }

  const data = readText(callbackQuery.data);
  if (data === undefined) {
    return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
  }
  if (data.length > MAX_CALLBACK_DATA_LENGTH) {
    return rejected('TELEGRAM_CALLBACK_TOO_LONG', updateId);
  }

  const message = callbackQuery.message;
  let chatId = fromId;
  if (message !== undefined) {
    if (!isRecord(message)) {
      return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
    }
    const chat = readChat(message.chat);
    if (chat === undefined) {
      return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
    }
    if (chat.type !== 'private') {
      return ignored('unsupported_chat_type', updateId);
    }
    chatId = chat.id;
    if (chatId !== fromId) {
      return rejected('TELEGRAM_IDENTITY_INVALID', updateId);
    }
  }

  const languageMatch = LANGUAGE_CALLBACK_PATTERN.exec(data);
  if (languageMatch !== null) {
    const language = normalizeLanguage(languageMatch[1] ?? 'uz-Latn');
    return accepted({
      updateId,
      updateType: 'callback_query',
      schemaVersion: 1,
      eventType: 'callback.language',
      telegramUserId: fromId,
      chatId,
      payload: {
        kind: 'language_callback',
        language,
      },
    });
  }

  return ignored('unsupported_callback', updateId);
}

export function normalizeTelegramUpdate(input: unknown): TelegramNormalizationResult {
  if (!isRecord(input)) {
    return rejected('TELEGRAM_UPDATE_INVALID', null);
  }

  const updateId = readSafePositiveInteger(input.update_id);
  if (updateId === undefined) {
    return rejected('TELEGRAM_UPDATE_ID_INVALID', null);
  }

  const hasMessage = Object.prototype.hasOwnProperty.call(input, 'message');
  const hasCallback = Object.prototype.hasOwnProperty.call(input, 'callback_query');
  const hasChatMember = Object.prototype.hasOwnProperty.call(input, 'my_chat_member');

  if (hasMessage && hasCallback) {
    return rejected('TELEGRAM_UNSUPPORTED_SHAPE', updateId);
  }

  if (hasMessage) {
    const message = input.message;
    if (!isRecord(message)) {
      return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
    }
    return normalizePrivateMessage(updateId, message);
  }

  if (hasCallback) {
    const callbackQuery = input.callback_query;
    if (!isRecord(callbackQuery)) {
      return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
    }
    return normalizeCallbackQuery(updateId, callbackQuery);
  }

  if (hasChatMember) {
    return ignored('unsupported_update_type', updateId);
  }

  return ignored('unsupported_update_type', updateId);
}

export const normalizeUpdate = normalizeTelegramUpdate;
export const parseTelegramUpdate = normalizeTelegramUpdate;