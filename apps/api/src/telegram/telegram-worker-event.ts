import {
  assertChallengeHash,
  assertPositiveBigInt,
  assertUuid,
  isRecord,
} from './telegram-repository.shared.js';
import type { TelegramInboxRow } from './telegram-inbox.repository.js';
import { TELEGRAM_SCHEMA_VERSION } from './telegram.types.js';
import type { TelegramLocale } from './telegram.types.js';

export type TelegramWorkerStoredEvent =
  | {
      readonly kind: 'command.start.auth';
      readonly rowId: string;
      readonly updateId: bigint;
      readonly telegramUserId: bigint;
      readonly telegramChatId: bigint;
      readonly challengeId: string;
      readonly fencingToken: bigint;
      readonly leaseOwner: string;
      readonly attemptCount: number;
    }
  | {
      readonly kind: 'auth.contact';
      readonly rowId: string;
      readonly updateId: bigint;
      readonly telegramUserId: bigint;
      readonly telegramChatId: bigint;
      readonly phoneNumber: string;
      readonly fencingToken: bigint;
      readonly leaseOwner: string;
      readonly attemptCount: number;
    }
  | {
      readonly kind: 'command.start';
      readonly rowId: string;
      readonly updateId: bigint;
      readonly telegramUserId: bigint;
      readonly telegramChatId: bigint;
      readonly fencingToken: bigint;
      readonly leaseOwner: string;
      readonly attemptCount: number;
    }
  | {
      readonly kind: 'command.help';
      readonly rowId: string;
      readonly updateId: bigint;
      readonly telegramUserId: bigint;
      readonly telegramChatId: bigint;
      readonly fencingToken: bigint;
      readonly leaseOwner: string;
      readonly attemptCount: number;
    }
  | {
      readonly kind: 'command.settings';
      readonly rowId: string;
      readonly updateId: bigint;
      readonly telegramUserId: bigint;
      readonly telegramChatId: bigint;
      readonly fencingToken: bigint;
      readonly leaseOwner: string;
      readonly attemptCount: number;
    }
  | {
      readonly kind: 'command.start.link';
      readonly rowId: string;
      readonly updateId: bigint;
      readonly telegramUserId: bigint;
      readonly telegramChatId: bigint;
      readonly challengeTokenHash: string;
      readonly fencingToken: bigint;
      readonly leaseOwner: string;
      readonly attemptCount: number;
    }
  | {
      readonly kind: 'callback.language';
      readonly rowId: string;
      readonly updateId: bigint;
      readonly telegramUserId: bigint;
      readonly telegramChatId: bigint;
      readonly callbackQueryId: string;
      readonly language: TelegramLocale;
      readonly fencingToken: bigint;
      readonly leaseOwner: string;
      readonly attemptCount: number;
    };

export function bigintToSafeNumber(value: bigint, field: string): number {
  if (value <= 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`Telegram ${field} is not a safe JavaScript number.`);
  }
  const numberValue = Number(value);
  if (!Number.isSafeInteger(numberValue) || BigInt(numberValue) !== value) {
    throw new Error(`Telegram ${field} cannot be converted without precision loss.`);
  }
  return numberValue;
}

const ALLOWED_COMMAND_FIELDS = new Set(['kind', 'command']);
const ALLOWED_AUTH_START_FIELDS = new Set(['kind', 'challenge_id']);
const ALLOWED_AUTH_CONTACT_FIELDS = new Set(['kind', 'phone_number']);
const ALLOWED_START_LINK_FIELDS = new Set(['kind', 'challenge_token_hash']);
const ALLOWED_LANGUAGE_FIELDS = new Set(['kind', 'language']);

function assertExactFields(payload: Record<string, unknown>, allowed: Set<string>, label: string): void {
  for (const key of Object.keys(payload)) {
    if (!allowed.has(key)) {
      throw new Error(`Telegram inbox ${label} payload has unexpected field ${key}.`);
    }
  }
  for (const key of allowed) {
    if (!Object.prototype.hasOwnProperty.call(payload, key)) {
      throw new Error(`Telegram inbox ${label} payload is missing ${key}.`);
    }
  }
}

function assertUpdateId(value: bigint): bigint {
  if (typeof value !== 'bigint' || value <= 0n || value > 9223372036854775807n) {
    throw new Error('Telegram inbox update id is invalid.');
  }
  return value;
}

function assertAttemptCount(value: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 5) {
    throw new Error('Telegram inbox attempt count is invalid.');
  }
  return value;
}

export function validateStoredEvent(row: TelegramInboxRow): TelegramWorkerStoredEvent {
  if (row.status !== 'processing') {
    throw new Error('Telegram inbox row is not processing.');
  }
  if (row.leaseOwner === null) {
    throw new Error('Telegram inbox row has no lease owner.');
  }
  if (row.leaseExpiresAt === null) {
    throw new Error('Telegram inbox row has no lease expiry.');
  }
  // The database enforces expiry on fenced operations. Host clocks may drift.
  if (row.schemaVersion !== TELEGRAM_SCHEMA_VERSION) {
    throw new Error('Telegram inbox schema version is unsupported.');
  }
  if (row.telegramUserId === null || row.telegramChatId === null) {
    throw new Error('Telegram inbox identity is missing.');
  }
  const telegramUserId = assertPositiveBigInt(row.telegramUserId, 'TELEGRAM_USER_ID');
  const telegramChatId = assertPositiveBigInt(row.telegramChatId, 'TELEGRAM_CHAT_ID');
  if (telegramUserId !== telegramChatId) {
    throw new Error('Telegram inbox private identity is inconsistent.');
  }
  const fencingToken = assertPositiveBigInt(row.fencingToken, 'FENCING_TOKEN');
  const id = assertUuid(row.id, 'INBOX_ID');
  const leaseOwner = row.leaseOwner;
  const updateId = assertUpdateId(row.updateId);
  const attemptCount = assertAttemptCount(row.attemptCount);

  const common = {
    rowId: id,
    updateId,
    telegramUserId,
    telegramChatId,
    fencingToken,
    leaseOwner,
    attemptCount,
  };

  const eventType = row.eventType;
  const payload = row.payload;
  if (!isRecord(payload)) {
    throw new Error('Telegram inbox payload is invalid.');
  }

  if (row.updateType === 'message' && payload.kind === 'command') {
    assertExactFields(payload, ALLOWED_COMMAND_FIELDS, 'command');
    const command = payload.command;
    if (command !== 'start' && command !== 'help' && command !== 'settings') {
      throw new Error('Telegram inbox command payload is invalid.');
    }
    if (eventType !== `command.${command}`) {
      throw new Error('Telegram inbox event type does not match payload.');
    }
    if (command === 'start') {
      return { ...common, kind: 'command.start' };
    }
    if (command === 'help') {
      return { ...common, kind: 'command.help' };
    }
    return { ...common, kind: 'command.settings' };
  }

  if (row.updateType === 'message' && payload.kind === 'auth_start') {
    assertExactFields(payload, ALLOWED_AUTH_START_FIELDS, 'auth_start');
    if (eventType !== 'command.start.auth') {
      throw new Error('Telegram inbox event type does not match payload.');
    }
    const challengeId = payload.challenge_id;
    if (typeof challengeId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(challengeId)) {
      throw new Error('Telegram inbox auth challenge id is invalid.');
    }
    return { ...common, kind: 'command.start.auth', challengeId };
  }

  if (row.updateType === 'message' && payload.kind === 'auth_contact') {
    assertExactFields(payload, ALLOWED_AUTH_CONTACT_FIELDS, 'auth_contact');
    if (eventType !== 'auth.contact') {
      throw new Error('Telegram inbox event type does not match payload.');
    }
    const phoneNumber = payload.phone_number;
    if (typeof phoneNumber !== 'string' || phoneNumber.trim() === '') {
      throw new Error('Telegram inbox auth contact phone is invalid.');
    }
    return { ...common, kind: 'auth.contact', phoneNumber: phoneNumber.trim() };
  }

  if (row.updateType === 'message' && payload.kind === 'start_link') {
    assertExactFields(payload, ALLOWED_START_LINK_FIELDS, 'start_link');
    if (eventType !== 'command.start.link') {
      throw new Error('Telegram inbox event type does not match payload.');
    }
    const challengeTokenHash = assertChallengeHash(payload.challenge_token_hash);
    return { ...common, kind: 'command.start.link', challengeTokenHash };
  }

  if (row.updateType === 'callback_query' && payload.kind === 'language_callback') {
    assertExactFields(payload, ALLOWED_LANGUAGE_FIELDS, 'language_callback');
    if (eventType !== 'callback.language') {
      throw new Error('Telegram inbox event type does not match payload.');
    }
    const language = payload.language;
    if (language !== 'uz-Latn' && language !== 'ru') {
      throw new Error('Telegram inbox language is invalid.');
    }
    const callbackQueryId = row.callbackQueryId;
    if (
      typeof callbackQueryId !== 'string' ||
      callbackQueryId.length < 1 ||
      callbackQueryId.length > 256 ||
      callbackQueryId.includes('\u0000')
    ) {
      throw new Error('Telegram inbox callback query id is invalid.');
    }
    // Reject duplicate callback identifiers under both forms.
    if (
      Object.prototype.hasOwnProperty.call(payload, 'callbackQueryId') ||
      Object.prototype.hasOwnProperty.call(payload, 'callback_query_id')
    ) {
      throw new Error('Telegram inbox payload must not duplicate callback query id.');
    }
    return { ...common, kind: 'callback.language', callbackQueryId, language };
  }

  throw new Error('Telegram inbox stored event is unsupported.');
}