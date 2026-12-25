import type {
  TelegramAnswerCallbackQueryRequest,
  TelegramBotApiTransport,
  TelegramSendMessageRequest,
  TelegramTransportResult,
} from './telegram.types.js';

export class MockTelegramBotApiTransport implements TelegramBotApiTransport {
  readonly #queuedResults: TelegramTransportResult[] = [];
  #defaultResult: TelegramTransportResult = { outcome: 'sent', messageId: 1 };
  readonly calls: Array<{
    readonly method: 'sendMessage' | 'answerCallbackQuery';
    readonly request: TelegramSendMessageRequest | TelegramAnswerCallbackQueryRequest;
  }> = [];

  enqueueResult(result: TelegramTransportResult): this {
    this.#queuedResults.push(result);
    return this;
  }

  setDefaultResult(result: TelegramTransportResult): this {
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