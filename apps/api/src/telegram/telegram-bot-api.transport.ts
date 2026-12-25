import type {
  TelegramAnswerCallbackQueryRequest,
  TelegramBotApiTransport,
  TelegramSendMessageRequest,
  TelegramTransportAmbiguityCode,
  TelegramTransportErrorCode,
  TelegramTransportResult,
} from './telegram.types.js';

const TRANSPORT_ERROR_CODES: readonly TelegramTransportErrorCode[] = [
  'invalid_request',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
  'payload_too_large',
  'unsupported',
];

const TRANSPORT_AMBIGUITY_CODES: readonly TelegramTransportAmbiguityCode[] = [
  'timeout',
  'connection_reset',
  'unknown_response',
  'expired_lease',
];

function isSafePositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isValidTransportResult(result: TelegramTransportResult): boolean {
  switch (result.outcome) {
    case 'message_sent':
      return isSafePositiveInteger(result.messageId);
    case 'callback_answered':
      return true;
    case 'rate_limited':
      return isSafePositiveInteger(result.retryAfterSeconds);
    case 'rejected':
    case 'permanent_failure':
      return TRANSPORT_ERROR_CODES.includes(result.code);
    case 'ambiguous':
      return TRANSPORT_AMBIGUITY_CODES.includes(result.reasonCode);
    default:
      return false;
  }
}

export class MockTelegramBotApiTransport implements TelegramBotApiTransport {
  readonly #queuedResults: TelegramTransportResult[] = [];
  #defaultResult: TelegramTransportResult = { outcome: 'message_sent', messageId: 1 };
  readonly calls: Array<{
    readonly method: 'sendMessage' | 'answerCallbackQuery';
    readonly request: TelegramSendMessageRequest | TelegramAnswerCallbackQueryRequest;
  }> = [];

  enqueueResult(result: TelegramTransportResult): this {
    if (!isValidTransportResult(result)) {
      throw new Error('Invalid Telegram transport result.');
    }
    this.#queuedResults.push(result);
    return this;
  }

  setDefaultResult(result: TelegramTransportResult): this {
    if (!isValidTransportResult(result)) {
      throw new Error('Invalid Telegram transport result.');
    }
    this.#defaultResult = result;
    return this;
  }

  async sendMessage(request: TelegramSendMessageRequest): Promise<TelegramTransportResult> {
    this.calls.push({ method: 'sendMessage', request });
    return this.#nextResult();
  }

  async answerCallbackQuery(
    request: TelegramAnswerCallbackQueryRequest,
  ): Promise<TelegramTransportResult> {
    this.calls.push({ method: 'answerCallbackQuery', request });
    return this.#nextResult();
  }

  #nextResult(): TelegramTransportResult {
    const queued = this.#queuedResults.shift();
    return queued === undefined ? this.#defaultResult : queued;
  }
}

export { MockTelegramBotApiTransport as MockTelegramTransport };