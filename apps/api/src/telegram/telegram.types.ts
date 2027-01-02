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

export type TelegramCommand = 'start' | 'help' | 'settings';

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

export type TelegramNormalizedEvent =
  | {
      readonly updateId: number;
      readonly updateType: 'message';
      readonly schemaVersion: typeof TELEGRAM_SCHEMA_VERSION;
      readonly eventType: 'command.start';
      readonly telegramUserId: number;
      readonly chatId: number;
      readonly payload: {
        readonly kind: 'command';
        readonly command: 'start';
      };
    }
  | {
      readonly updateId: number;
      readonly updateType: 'message';
      readonly schemaVersion: typeof TELEGRAM_SCHEMA_VERSION;
      readonly eventType: 'command.help';
      readonly telegramUserId: number;
      readonly chatId: number;
      readonly payload: {
        readonly kind: 'command';
        readonly command: 'help';
      };
    }
  | {
      readonly updateId: number;
      readonly updateType: 'message';
      readonly schemaVersion: typeof TELEGRAM_SCHEMA_VERSION;
      readonly eventType: 'command.settings';
      readonly telegramUserId: number;
      readonly chatId: number;
      readonly payload: {
        readonly kind: 'command';
        readonly command: 'settings';
      };
    }
  | {
      readonly updateId: number;
      readonly updateType: 'message';
      readonly schemaVersion: typeof TELEGRAM_SCHEMA_VERSION;
      readonly eventType: 'command.start.auth';
      readonly telegramUserId: number;
      readonly chatId: number;
      readonly payload: {
        readonly kind: 'auth_start';
        readonly challengeId: string;
      };
    }
  | {
      readonly updateId: number;
      readonly updateType: 'message';
      readonly schemaVersion: typeof TELEGRAM_SCHEMA_VERSION;
      readonly eventType: 'auth.contact';
      readonly telegramUserId: number;
      readonly chatId: number;
      readonly payload: {
        readonly kind: 'auth_contact';
        readonly phoneHash: string;
      };
    }
  | {
      readonly updateId: number;
      readonly updateType: 'message';
      readonly schemaVersion: typeof TELEGRAM_SCHEMA_VERSION;
      readonly eventType: 'command.start.link';
      readonly telegramUserId: number;
      readonly chatId: number;
      readonly payload: {
        readonly kind: 'start_link';
        readonly challengeTokenHash: string;
      };
    }
  | {
      readonly updateId: number;
      readonly updateType: 'callback_query';
      readonly schemaVersion: typeof TELEGRAM_SCHEMA_VERSION;
      readonly eventType: 'callback.language';
      readonly telegramUserId: number;
      readonly chatId: number;
      readonly payload: {
        readonly kind: 'language_callback';
        readonly language: TelegramLocale;
        readonly callbackQueryId: string;
      };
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

export type TelegramTransportErrorCode =
  | 'invalid_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'payload_too_large'
  | 'unsupported';

export type TelegramTransportAmbiguityCode =
  | 'timeout'
  | 'connection_reset'
  | 'unknown_response'
  | 'expired_lease';

export type TelegramTransportResult =
  | {
      readonly outcome: 'message_sent';
      readonly messageId: number;
    }
  | {
      readonly outcome: 'callback_answered';
    }
  | {
      readonly outcome: 'rate_limited';
      readonly retryAfterSeconds: number;
    }
  | {
      readonly outcome: 'rejected';
      readonly code: TelegramTransportErrorCode;
    }
  | {
      readonly outcome: 'permanent_failure';
      readonly code: TelegramTransportErrorCode;
    }
  | {
      readonly outcome: 'ambiguous';
      readonly reasonCode: TelegramTransportAmbiguityCode;
    };

export interface TelegramInlineKeyboardButton {
  readonly text: string;
  readonly callbackData: 'lang:uz-Latn' | 'lang:ru';
}

export interface TelegramSendMessageRequest {
  readonly chatId: number;
  readonly text: string;
  readonly inlineKeyboard?: readonly (readonly TelegramInlineKeyboardButton[])[];
  readonly replyKeyboard?: {
    readonly requestContact: true;
    readonly text?: string;
  };
}

export interface TelegramAnswerCallbackQueryRequest {
  readonly callbackQueryId: string;
  readonly text?: string;
  readonly showAlert?: boolean;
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