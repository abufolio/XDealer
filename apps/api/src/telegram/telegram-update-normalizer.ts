import { createHash } from 'node:crypto';

import { normalizePhone } from '../auth/phone-normalization.js';

import { TELEGRAM_SCHEMA_VERSION } from './telegram.types.js';
import type {
  TelegramErrorCode,
  TelegramIgnoredReason,
  TelegramLocale,
  TelegramNormalizationResult,
  TelegramNormalizedEvent,
} from './telegram.types.js';

const MAX_COMMAND_TEXT_LENGTH = 256;
const MAX_CALLBACK_DATA_BYTES = 64;
const MAX_CALLBACK_QUERY_ID_LENGTH = 256;
const LINK_TOKEN_LENGTH = 43;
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

/**
 * The proposed challenge token is 32 random bytes encoded as unpadded
 * Base64URL (43 characters). SHA-256 hashes the canonical encoded token text,
 * not the decoded bytes, so challenge creation and consumption use the same
 * transmitted token string.
 */
function isCanonicalLinkToken(token: string): boolean {
  if (token.length !== LINK_TOKEN_LENGTH || !LINK_TOKEN_PATTERN.test(token)) {
    return false;
  }

  let decoded: Buffer;
  try {
    decoded = Buffer.from(token, 'base64url');
  } catch {
    return false;
  }

  if (decoded.length !== 32) {
    return false;
  }

  return decoded.toString('base64url') === token;
}

function hashLinkToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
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
    return rejected('TELEGRAM_IDENTITY_INVALID', updateId);
  }

  const contact = message.contact;
  if (isRecord(contact)) {
    const contactUserId =
      typeof contact.user_id === 'number' ? readSafePositiveInteger(contact.user_id) : undefined;
    if (contactUserId === undefined || contactUserId !== userId) {
      return rejected('TELEGRAM_IDENTITY_INVALID', updateId);
    }
    const phoneNumber = readText(contact.phone_number);
    const normalizedPhone = normalizePhone(phoneNumber);
    if (normalizedPhone === null) {
      return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
    }
    const phoneHash = createHash('sha256').update(normalizedPhone).digest('hex');
    return accepted({
      updateId,
      updateType: 'message',
      schemaVersion: TELEGRAM_SCHEMA_VERSION,
      eventType: 'auth.contact',
      telegramUserId: userId,
      chatId: chat.id,
      payload: { kind: 'auth_contact', phoneHash },
    });
  }

  const text = readText(message.text);
  if (text === undefined) {
    return ignored('unsupported_message', updateId);
  }
  if (text.length > MAX_COMMAND_TEXT_LENGTH) {
    return rejected('TELEGRAM_COMMAND_TOO_LONG', updateId);
  }

  const trimmed = text.trim();
  if (trimmed === '' || trimmed !== text) {
    return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
  }

  const commandMatch = /^(\/(?:start|help|settings))(?:(\s+)(.*))?$/u.exec(trimmed);
  if (commandMatch !== null) {
    const command = commandMatch[1] ?? '';
    const separator = commandMatch[2];
    const rest = commandMatch[3] ?? '';

    if (separator !== undefined && separator !== ' ') {
      return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
    }

    if (command === '/start') {
      if (separator === undefined) {
        return accepted({
          updateId,
          updateType: 'message',
          schemaVersion: TELEGRAM_SCHEMA_VERSION,
          eventType: 'command.start',
          telegramUserId: userId,
          chatId: chat.id,
          payload: { kind: 'command', command: 'start' },
        });
      }

      if (rest.includes(' ')) {
        return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
      }
      if (rest.startsWith('auth_')) {
        const challengeId = rest.slice('auth_'.length);
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(challengeId)) {
          return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
        }
        return accepted({
          updateId,
          updateType: 'message',
          schemaVersion: TELEGRAM_SCHEMA_VERSION,
          eventType: 'command.start.auth',
          telegramUserId: userId,
          chatId: chat.id,
          payload: { kind: 'auth_start', challengeId },
        });
      }

      if (!rest.startsWith('link_')) {
        return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
      }
      const token = rest.slice('link_'.length);
      if (!isCanonicalLinkToken(token)) {
        return rejected('TELEGRAM_LINK_TOKEN_INVALID', updateId);
      }
      return accepted({
        updateId,
        updateType: 'message',
        schemaVersion: TELEGRAM_SCHEMA_VERSION,
        eventType: 'command.start.link',
        telegramUserId: userId,
        chatId: chat.id,
        payload: {
          kind: 'start_link',
          challengeTokenHash: hashLinkToken(token),
        },
      });
    }

    if (separator !== undefined) {
      return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
    }

    if (command === '/help') {
      return accepted({
        updateId,
        updateType: 'message',
        schemaVersion: TELEGRAM_SCHEMA_VERSION,
        eventType: 'command.help',
        telegramUserId: userId,
        chatId: chat.id,
        payload: { kind: 'command', command: 'help' },
      });
    }

    return accepted({
      updateId,
      updateType: 'message',
      schemaVersion: TELEGRAM_SCHEMA_VERSION,
      eventType: 'command.settings',
      telegramUserId: userId,
      chatId: chat.id,
      payload: { kind: 'command', command: 'settings' },
    });
  }

  if (trimmed.startsWith('/')) {
    return ignored('unsupported_command', updateId);
  }

  return ignored('unsupported_message', updateId);
}

function normalizeCallbackQuery(
  updateId: number,
  callbackQuery: Record<string, unknown>,
): TelegramNormalizationResult {
  const callbackQueryId = readText(callbackQuery.id);
  if (
    callbackQueryId === undefined ||
    callbackQueryId === '' ||
    callbackQueryId.length > MAX_CALLBACK_QUERY_ID_LENGTH ||
    callbackQueryId.includes('\u0000')
  ) {
    return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
  }

  const fromId = readUser(callbackQuery.from);
  if (fromId === undefined) {
    return rejected('TELEGRAM_IDENTITY_INVALID', updateId);
  }

  const data = readText(callbackQuery.data);
  if (data === undefined) {
    return rejected('TELEGRAM_MALFORMED_MESSAGE', updateId);
  }
  if (Buffer.byteLength(data, 'utf8') > MAX_CALLBACK_DATA_BYTES) {
    return rejected('TELEGRAM_CALLBACK_TOO_LONG', updateId);
  }

  const message = callbackQuery.message;
  if (message === undefined) {
    return ignored('unsupported_callback', updateId);
  }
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
  if (chat.id !== fromId) {
    return rejected('TELEGRAM_IDENTITY_INVALID', updateId);
  }

  const languageMatch = LANGUAGE_CALLBACK_PATTERN.exec(data);
  if (languageMatch !== null) {
    const language = normalizeLanguage(languageMatch[1] ?? 'uz-Latn');
    return accepted({
      updateId,
      updateType: 'callback_query',
      schemaVersion: TELEGRAM_SCHEMA_VERSION,
      eventType: 'callback.language',
      telegramUserId: fromId,
      chatId: chat.id,
      payload: {
        kind: 'language_callback',
        language,
        callbackQueryId,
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

  const supportedUpdateCount = Number(hasMessage) + Number(hasCallback) + Number(hasChatMember);
  if (supportedUpdateCount > 1) {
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