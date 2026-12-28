/**
 * Centralized, default-deny authorization for the Telegram bot.
 *
 * Telegram owner identity is a single numeric user ID. Usernames and display
 * names are never trusted. The policy is intentionally pure and has no NestJS,
 * Prisma, network or storage dependency.
 */

export const TELEGRAM_OWNER_ID_MAX = 2 ** 52 - 1;

export type TelegramOwnerDenialReason =
  | 'owner_not_configured'
  | 'invalid_owner_id'
  | 'not_owner'
  | 'bot_sender'
  | 'non_private_chat'
  | 'identity_mismatch'
  | 'missing_sender'
  | 'missing_chat'
  | 'missing_callback_context'
  | 'inline_callback';

export type TelegramOwnerAuthorizationResult =
  | {
      readonly allowed: true;
      readonly ownerId: number;
      readonly userId: number;
      readonly chatId: number;
    }
  | {
      readonly allowed: false;
      readonly reason: TelegramOwnerDenialReason;
    };

export type TelegramOwnerParseResult =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly reason: string };

export function parseTelegramOwnerUserId(value: unknown): TelegramOwnerParseResult {
  if (typeof value === 'boolean' || value === null || value === undefined) {
    return { ok: false, reason: 'must be a positive integer' };
  }

  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value <= 0 || value > TELEGRAM_OWNER_ID_MAX) {
      return { ok: false, reason: 'must be a positive integer within the Telegram 52-bit range' };
    }
    return { ok: true, value };
  }

  if (typeof value === 'string') {
    if (!/^[1-9][0-9]*$/.test(value)) {
      return { ok: false, reason: 'must be a positive integer within the Telegram 52-bit range' };
    }
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > TELEGRAM_OWNER_ID_MAX) {
      return { ok: false, reason: 'must be a positive integer within the Telegram 52-bit range' };
    }
    return { ok: true, value: parsed };
  }

  return { ok: false, reason: 'must be a positive integer' };
}

export function isTelegramOwnerUserId(value: unknown): value is number {
  return parseTelegramOwnerUserId(value).ok;
}

export function isTelegramPrivateChatType(value: unknown): boolean {
  return value === 'private';
}

interface NormalizedIdentity {
  readonly fromId: number | undefined;
  readonly chatId: number | undefined;
  readonly chatType: unknown;
  readonly isBot: boolean;
  readonly hasSender: boolean;
  readonly hasChat: boolean;
}

function readPositiveInteger(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
    return value;
  }
  if (typeof value === 'string' && /^[1-9][0-9]*$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return undefined;
}

function normalizeMessageIdentity(input: unknown): NormalizedIdentity {
  const record = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  const message =
    typeof record.message === 'object' && record.message !== null
      ? (record.message as Record<string, unknown>)
      : record;
  const from =
    typeof message.from === 'object' && message.from !== null
      ? (message.from as Record<string, unknown>)
      : typeof record.from === 'object' && record.from !== null
        ? (record.from as Record<string, unknown>)
        : undefined;
  const chat =
    typeof message.chat === 'object' && message.chat !== null
      ? (message.chat as Record<string, unknown>)
      : typeof record.chat === 'object' && record.chat !== null
        ? (record.chat as Record<string, unknown>)
        : undefined;

  return {
    fromId: from === undefined ? undefined : readPositiveInteger(from.id),
    chatId: chat === undefined ? undefined : readPositiveInteger(chat.id),
    chatType: chat?.type,
    isBot: from?.is_bot === true,
    hasSender: from !== undefined,
    hasChat: chat !== undefined,
  };
}

function normalizeCallbackIdentity(input: unknown): {
  readonly hasContext: boolean;
  readonly inlineOnly: boolean;
  readonly identity: NormalizedIdentity;
} {
  const record = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  const callback =
    typeof record.callback_query === 'object' && record.callback_query !== null
      ? (record.callback_query as Record<string, unknown>)
      : record;
  const message =
    typeof callback.message === 'object' && callback.message !== null
      ? (callback.message as Record<string, unknown>)
      : undefined;

  return {
    hasContext: message !== undefined,
    inlineOnly: callback.message === undefined && record.message === undefined,
    identity: normalizeMessageIdentity({ from: callback.from, chat: message?.chat, message }),
  };
}

function authorizeIdentity(
  ownerId: number | undefined,
  identity: NormalizedIdentity,
): TelegramOwnerAuthorizationResult {
  if (ownerId === undefined) {
    return { allowed: false, reason: 'owner_not_configured' };
  }
  const parsed = parseTelegramOwnerUserId(ownerId);
  if (!parsed.ok) {
    return { allowed: false, reason: 'invalid_owner_id' };
  }
  const canonicalOwnerId = parsed.value;

  if (!identity.hasSender) {
    return { allowed: false, reason: 'missing_sender' };
  }
  if (!identity.hasChat) {
    return { allowed: false, reason: 'missing_chat' };
  }
  if (identity.fromId === undefined || identity.chatId === undefined) {
    return { allowed: false, reason: 'identity_mismatch' };
  }
  if (identity.isBot) {
    return { allowed: false, reason: 'bot_sender' };
  }
  if (!isTelegramPrivateChatType(identity.chatType)) {
    return { allowed: false, reason: 'non_private_chat' };
  }
  if (identity.fromId !== identity.chatId) {
    return { allowed: false, reason: 'identity_mismatch' };
  }
  if (identity.fromId !== canonicalOwnerId || identity.chatId !== canonicalOwnerId) {
    return { allowed: false, reason: 'not_owner' };
  }

  return {
    allowed: true,
    ownerId: canonicalOwnerId,
    userId: identity.fromId,
    chatId: identity.chatId,
  };
}

export function authorizeTelegramOwnerMessage(
  input: unknown,
  ownerUserId?: unknown,
): TelegramOwnerAuthorizationResult {
  const record = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  const ownerId = ownerUserId === undefined ? record.ownerUserId ?? record.ownerId : ownerUserId;
  return authorizeIdentity(parseOwner(ownerId), normalizeMessageIdentity(input));
}

export function authorizeTelegramOwnerCallback(
  input: unknown,
  ownerUserId?: unknown,
): TelegramOwnerAuthorizationResult {
  const record = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  const ownerId = ownerUserId === undefined ? record.ownerUserId ?? record.ownerId : ownerUserId;
  const normalized = normalizeCallbackIdentity(input);
  if (!normalized.hasContext) {
    return {
      allowed: false,
      reason: normalized.inlineOnly ? 'inline_callback' : 'missing_callback_context',
    };
  }
  return authorizeIdentity(parseOwner(ownerId), normalized.identity);
}

export function authorizeTelegramOwnerUpdate(
  input: unknown,
  ownerUserId?: unknown,
): TelegramOwnerAuthorizationResult {
  const record = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  const ownerId = ownerUserId === undefined ? record.ownerUserId ?? record.ownerId : ownerUserId;

  if (record.callback_query !== undefined || record.kind === 'callback') {
    return authorizeTelegramOwnerCallback(input, ownerId);
  }
  if (record.message !== undefined || record.kind === 'message') {
    return authorizeTelegramOwnerMessage(input, ownerId);
  }

  // Allow callers to pass a pre-extracted identity object.
  if (record.from !== undefined || record.chat !== undefined) {
    return authorizeTelegramOwnerMessage(input, ownerId);
  }

  return { allowed: false, reason: 'missing_callback_context' };
}

function parseOwner(value: unknown): number | undefined {
  const parsed = parseTelegramOwnerUserId(value);
  return parsed.ok ? parsed.value : undefined;
}

export class TelegramOwnerPolicy {
  readonly #ownerUserId: number | undefined;

  constructor(ownerUserId?: unknown) {
    const parsed = parseTelegramOwnerUserId(ownerUserId);
    this.#ownerUserId = parsed.ok ? parsed.value : undefined;
  }

  get ownerId(): number | undefined {
    return this.#ownerUserId;
  }

  get isConfigured(): boolean {
    return this.#ownerUserId !== undefined;
  }

  isOwner(value: unknown): boolean {
    const parsed = parseTelegramOwnerUserId(value);
    return parsed.ok && this.#ownerUserId !== undefined && parsed.value === this.#ownerUserId;
  }

  authorizeMessage(input: unknown): TelegramOwnerAuthorizationResult {
    return authorizeTelegramOwnerMessage(input, this.#ownerUserId);
  }

  authorizeCallback(input: unknown): TelegramOwnerAuthorizationResult {
    return authorizeTelegramOwnerCallback(input, this.#ownerUserId);
  }

  authorizeUpdate(input: unknown): TelegramOwnerAuthorizationResult {
    return authorizeTelegramOwnerUpdate(input, this.#ownerUserId);
  }
}

export function createTelegramOwnerPolicy(ownerUserId?: unknown): TelegramOwnerPolicy {
  return new TelegramOwnerPolicy(ownerUserId);
}

export default TelegramOwnerPolicy;