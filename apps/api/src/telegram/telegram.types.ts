/**
 * Isolated Telegram foundation contracts.
 *
 * These types describe untrusted Telegram input and normalized, privacy-safe
 * results. They are intentionally pure: no NestJS, Prisma, network or storage
 * dependency is allowed here.
 */

export const TELEGRAM_SCHEMA_VERSION = 1 as const;

export type TelegramLocale = 'uz-Latn' | 'ru';

export type TelegramChatType = 'private' | 'group' | 'supergroup' | 'channel';

export type TelegramUpdateType = 'message' | 'callback_query' | 'my_chat_member' | 'unknown';

export type TelegramEventType =
  | 'command.start'
  | 'command.help'
  | 'command.settings'
  | 'command.start.link'
  | 'callback.language';

export type TelegramErrorCode =
  | 'TELEGRAM_UPDATE_INVALID'
  | 'TELEGRAM_UPDATE_ID_INVALID'
  | 'TELEGRAM_UNSUPPORTED_SHAPE'
  | 'TELEGRAM_MALFORMED_MESSAGE'
  | 'TELEGRAM_CHAT_NOT_PRIVATE'
  | 'TELEGRAM_COMMAND_TOO_LONG'
  | 'TELEGRAM_CALLBACK_TOO_LONG'
  | 'TELEGRAM_LINK_TOKEN_INVALID'
  | 'TELEGRAM_IDENTITY_INVALID'
  | 'TELEGRAM_WEBHOOK_SECRET_MISSING'
  | 'TELEGRAM_WEBHOOK_SECRET_EMPTY'
  | 'TELEGRAM_WEBHOOK_SECRET_MALFORMED'
  | 'TELEGRAM_WEBHOOK_SECRET_INVALID';

export type TelegramIgnoredReason =
  | 'unsupported_update_type'
  | 'unsupported_chat_type'
  | 'unsupported_message'
  | 'unsupported_command'
  | 'unsupported_callback';

export interface TelegramNormalizedEvent {
  readonly updateId: number;
  readonly updateType: 'message' | 'callback_query';
  readonly schemaVersion: typeof TELEGRAM_SCHEMA_VERSION;
  readonly eventType: TelegramEventType;
  readonly telegramUserId: number;
  readonly chatId: number;
  readonly payload: TelegramEventPayload;
}

export type TelegramEventPayload =
  | {
      readonly kind: 'command';
      readonly command: 'start' | 'help' | 'settings';
    }
  | {
      readonly kind: 'start_link';
      readonly challengeTokenHash: string;
    }
  | {
      readonly kind: 'language_callback';
      readonly language: TelegramLocale;
    };

export interface TelegramIgnoredUpdate {
  readonly status: 'ignored';
  readonly reason: TelegramIgnoredReason;
  readonly updateId: number | null;
}

export interface TelegramRejectedUpdate {
  readonly status: 'rejected';
  readonly code: TelegramErrorCode;
  readonly message: string;
  readonly updateId: number | null;
}

export interface TelegramAcceptedUpdate {
  readonly status: 'accepted';
  readonly event: TelegramNormalizedEvent;
}

export type TelegramNormalizationResult =
  | TelegramAcceptedUpdate
  | TelegramIgnoredUpdate
  | TelegramRejectedUpdate;

export type TelegramWebhookSecretResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: TelegramErrorCode };

export type TelegramTransportOutcome =
  | 'sent'
  | 'rate_limited'
  | 'rejected'
  | 'failed'
  | 'ambiguous';

export interface TelegramSendMessageRequest {
  readonly chatId: number;
  readonly text: string;
}

export interface TelegramAnswerCallbackQueryRequest {
  readonly callbackQueryId: string;
  readonly text?: string;
  readonly showAlert?: boolean;
}

export interface TelegramTransportResult {
  readonly outcome: TelegramTransportOutcome;
  readonly messageId?: number;
  readonly retryAfterSeconds?: number;
  readonly code?: string;
  readonly description?: string;
  readonly reason?: string;
}

export interface TelegramBotApiTransport {
  sendMessage(request: TelegramSendMessageRequest): Promise<TelegramTransportResult>;
  answerCallbackQuery(
    request: TelegramAnswerCallbackQueryRequest,
  ): Promise<TelegramTransportResult>;
}

export type TelegramBotResponseKind =
  | 'start'
  | 'help'
  | 'settings'
  | 'languageSelection'
  | 'linkSuccess'
  | 'linkConflict'
  | 'linkExpired';

export interface TelegramBotLinks {
  readonly miniAppUrl?: string;
  readonly supportUrl?: string;
}