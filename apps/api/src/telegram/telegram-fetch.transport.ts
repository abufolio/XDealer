import type {
  TelegramAnswerCallbackQueryRequest,
  TelegramBotApiTransport,
  TelegramSendMessageRequest,
  TelegramTransportResult,
} from './telegram.types.js';

const TELEGRAM_API_ORIGIN = 'https://api.telegram.org';
const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_MAX_RESPONSE_BYTES = 65_536;


type FetchImplementation = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface FetchTelegramBotApiTransportOptions {
  readonly botToken?: string;
  readonly token?: string;
  readonly fetch?: FetchImplementation;
  readonly timeoutMs?: number;
  readonly maxResponseBytes?: number;
  readonly signal?: AbortSignal;
  readonly ownerUserId?: unknown;
  readonly allowedChatId?: unknown;
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function combineAbortSignals(signals: readonly AbortSignal[]): AbortSignal {
  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason);
      return controller.signal;
    }
    signal.addEventListener(
      'abort',
      () => {
        controller.abort(signal.reason);
      },
      { once: true },
    );
  }
  return controller.signal;
}

function classifyNetworkError(error: unknown, timedOut: boolean): TelegramTransportResult {
  if (timedOut) {
    return { outcome: 'ambiguous', reasonCode: 'timeout' };
  }
  const name = error instanceof Error ? error.name : '';
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  if (name === 'AbortError') {
    return { outcome: 'ambiguous', reasonCode: 'timeout' };
  }
  if (message.includes('redirect')) {
    return { outcome: 'permanent_failure', code: 'invalid_request' };
  }
  if (message.includes('reset') || message.includes('econnreset')) {
    return { outcome: 'ambiguous', reasonCode: 'connection_reset' };
  }
  if (message.includes('timeout') || message.includes('timed out')) {
    return { outcome: 'ambiguous', reasonCode: 'timeout' };
  }
  return { outcome: 'ambiguous', reasonCode: 'connection_reset' };
}

function mapHttpStatus(status: number): TelegramTransportResult | undefined {
  switch (status) {
    case 400:
      return { outcome: 'rejected', code: 'invalid_request' };
    case 401:
      return { outcome: 'rejected', code: 'unauthorized' };
    case 403:
      return { outcome: 'rejected', code: 'forbidden' };
    case 404:
      return { outcome: 'rejected', code: 'not_found' };
    case 409:
      return { outcome: 'rejected', code: 'conflict' };
    case 413:
      return { outcome: 'rejected', code: 'payload_too_large' };
    default:
      return undefined;
  }
}

export class FetchTelegramBotApiTransport implements TelegramBotApiTransport {
  readonly #botToken: string;
  readonly #fetch: FetchImplementation;
  readonly #timeoutMs: number;
  readonly #maxResponseBytes: number;
  readonly #shutdownSignal: AbortSignal | undefined;
  readonly #allowedChatId: number | undefined;
  readonly #activeControllers = new Set<AbortController>();

  constructor(
    optionsOrToken?:
      | string
      | FetchImplementation
      | FetchTelegramBotApiTransportOptions,
    second?: FetchImplementation | FetchTelegramBotApiTransportOptions,
  ) {
    let botToken: string | undefined;
    let fetchImpl: FetchImplementation | undefined;
    let timeoutMs = DEFAULT_TIMEOUT_MS;
    let maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES;
    let signal: AbortSignal | undefined;
    let allowedChatId: unknown;

    if (typeof optionsOrToken === 'string') {
      botToken = optionsOrToken;
      if (typeof second === 'function') {
        fetchImpl = second;
      } else if (second !== undefined) {
        const opts = second as FetchTelegramBotApiTransportOptions;
        fetchImpl = opts.fetch;
        timeoutMs = opts.timeoutMs ?? timeoutMs;
        maxResponseBytes = opts.maxResponseBytes ?? maxResponseBytes;
        signal = opts.signal;
        allowedChatId = opts.ownerUserId ?? opts.allowedChatId ?? allowedChatId;
        botToken = opts.botToken ?? opts.token ?? botToken;
      }
    } else if (typeof optionsOrToken === 'function') {
      fetchImpl = optionsOrToken;
      botToken = process.env.TELEGRAM_BOT_TOKEN;
      if (second !== undefined) {
        const opts = second as FetchTelegramBotApiTransportOptions;
        fetchImpl = opts.fetch ?? fetchImpl;
        timeoutMs = opts.timeoutMs ?? timeoutMs;
        maxResponseBytes = opts.maxResponseBytes ?? maxResponseBytes;
        signal = opts.signal;
        allowedChatId = opts.ownerUserId ?? opts.allowedChatId ?? allowedChatId;
        botToken = opts.botToken ?? opts.token ?? botToken;
      }
    } else if (optionsOrToken !== undefined) {
      const opts = optionsOrToken as FetchTelegramBotApiTransportOptions;
      botToken = opts.botToken ?? opts.token;
      fetchImpl = opts.fetch;
      timeoutMs = opts.timeoutMs ?? timeoutMs;
      maxResponseBytes = opts.maxResponseBytes ?? maxResponseBytes;
      signal = opts.signal;
      allowedChatId = opts.ownerUserId ?? opts.allowedChatId ?? allowedChatId;
    }

    if (botToken === undefined || botToken.trim() === '') {
      botToken = process.env.TELEGRAM_BOT_TOKEN;
    }
    if (botToken === undefined || botToken.trim() === '') {
      throw new Error('Telegram bot token is required for the live transport.');
    }
    this.#botToken = botToken;

    const resolvedFetch = fetchImpl ?? globalThis.fetch;
    if (typeof resolvedFetch !== 'function') {
      throw new Error('Fetch implementation is not available.');
    }
    this.#fetch = resolvedFetch as FetchImplementation;

    if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 60_000) {
      throw new Error('Telegram transport timeout must be a positive integer.');
    }
    this.#timeoutMs = timeoutMs;

    if (!Number.isInteger(maxResponseBytes) || maxResponseBytes <= 0) {
      throw new Error('Telegram transport response limit must be a positive integer.');
    }
    this.#maxResponseBytes = maxResponseBytes;
    this.#shutdownSignal = signal;
    if (typeof allowedChatId === 'number' && Number.isSafeInteger(allowedChatId) && allowedChatId > 0) {
      this.#allowedChatId = allowedChatId;
    } else if (typeof allowedChatId === 'string' && /^[1-9][0-9]*$/.test(allowedChatId)) {
      const parsed = Number(allowedChatId);
      if (Number.isSafeInteger(parsed) && parsed > 0) {
        this.#allowedChatId = parsed;
      }
    }
  }

  get activeRequestCount(): number {
    return this.#activeControllers.size;
  }

  abortAll(): void {
    for (const controller of this.#activeControllers) {
      controller.abort(new Error('shutdown'));
    }
  }

  shutdown(): void {
    this.abortAll();
  }

  async sendMessage(request: TelegramSendMessageRequest): Promise<TelegramTransportResult> {
    if (this.#allowedChatId !== undefined && request.chatId !== this.#allowedChatId) {
      return { outcome: 'rejected', code: 'forbidden' };
    }
    return this.#call('sendMessage', {
      chat_id: request.chatId,
      text: request.text,
      ...(request.inlineKeyboard !== undefined
        ? {
            reply_markup: {
              inline_keyboard: request.inlineKeyboard.map((row) =>
                row.map((button) => ({
                  text: button.text,
                  callback_data: button.callbackData,
                })),
              ),
            },
          }
        : {}),
    });
  }

  async answerCallbackQuery(
    request: TelegramAnswerCallbackQueryRequest,
  ): Promise<TelegramTransportResult> {
    return this.#call('answerCallbackQuery', {
      callback_query_id: request.callbackQueryId,
      ...(request.text !== undefined ? { text: request.text } : {}),
      ...(request.showAlert !== undefined ? { show_alert: request.showAlert } : {}),
    });
  }

  async #call(method: 'sendMessage' | 'answerCallbackQuery', payload: unknown): Promise<TelegramTransportResult> {
    const url = `${TELEGRAM_API_ORIGIN}/bot${this.#botToken}/${method}`;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new Error('timeout'));
    }, this.#timeoutMs);
    this.#activeControllers.add(controller);
    try {

    const signals: AbortSignal[] = [controller.signal];
    if (this.#shutdownSignal !== undefined) {
      signals.push(this.#shutdownSignal);
    }
    const signal = combineAbortSignals(signals);

    let response: Response;
    try {
      response = await this.#fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal,
      });
    } catch (error) {
      clearTimeout(timer);
      const timedOut =
        controller.signal.aborted &&
        !(this.#shutdownSignal !== undefined && this.#shutdownSignal.aborted);
      // If the external shutdown signal aborted, report cancellation as timeout-like ambiguity.
      const externalCancelled = this.#shutdownSignal !== undefined && this.#shutdownSignal.aborted;
      if (externalCancelled) {
        return { outcome: 'ambiguous', reasonCode: 'timeout' };
      }
      return classifyNetworkError(error, timedOut || controller.signal.aborted);
    }

    // Reject redirect responses defensively, even if fetch followed one.
    if (response.redirected || (response.status >= 300 && response.status < 400)) {
      clearTimeout(timer);
      try {
        await response.body?.cancel();
      } catch {
        // Ignore cancellation errors.
      }
      return { outcome: 'permanent_failure', code: 'invalid_request' };
    }

    let text = '';
    let bytes = 0;
    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    try {
      if (reader !== undefined) {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) {
            break;
          }
          const value = chunk.value;
          bytes += value.byteLength;
          if (bytes > this.#maxResponseBytes) {
            try {
              await reader.cancel();
            } catch {
              // Ignore cancellation errors.
            }
            clearTimeout(timer);
            return { outcome: 'ambiguous', reasonCode: 'unknown_response' };
          }
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
      } else {
        const buffer = await response.arrayBuffer();
        bytes = buffer.byteLength;
        if (bytes > this.#maxResponseBytes) {
          clearTimeout(timer);
          return { outcome: 'ambiguous', reasonCode: 'unknown_response' };
        }
        text = new TextDecoder().decode(buffer);
      }
    } catch {
      clearTimeout(timer);
      const externalCancelled = this.#shutdownSignal !== undefined && this.#shutdownSignal.aborted;
      if (externalCancelled) {
        return { outcome: 'ambiguous', reasonCode: 'timeout' };
      }
      if (controller.signal.aborted) {
        return { outcome: 'ambiguous', reasonCode: 'timeout' };
      }
      return { outcome: 'ambiguous', reasonCode: 'connection_reset' };
    }

    clearTimeout(timer);

    let parsed: unknown;
    try {
      parsed = text === '' ? undefined : JSON.parse(text);
    } catch {
      return { outcome: 'ambiguous', reasonCode: 'unknown_response' };
    }

    return this.#classifyResponse(method, response.status, parsed);
    } finally {
      this.#activeControllers.delete(controller);
      clearTimeout(timer);
    }
  }

  #classifyResponse(
    method: 'sendMessage' | 'answerCallbackQuery',
    status: number,
    body: unknown,
  ): TelegramTransportResult {
    const record = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : undefined;

    // A successful Telegram envelope requires an HTTP success status as well.
    if (record?.ok === true && status >= 200 && status < 300) {
      if (method === 'sendMessage') {
        const result = record.result;
        const resultRecord =
          typeof result === 'object' && result !== null ? (result as Record<string, unknown>) : undefined;
        const messageId = resultRecord?.message_id;
        if (isPositiveSafeInteger(messageId)) {
          return { outcome: 'message_sent', messageId };
        }
        return { outcome: 'ambiguous', reasonCode: 'unknown_response' };
      }
      return { outcome: 'callback_answered' };
    }

    // Conflicting success envelope on an HTTP error is not trusted.
    if (record?.ok === true) {
      return { outcome: 'ambiguous', reasonCode: 'unknown_response' };
    }

    // Telegram error envelope.
    if (record?.ok === false) {
      const errorCode = typeof record.error_code === 'number' ? record.error_code : status;
      const retryAfter = record.parameters;
      const retryAfterSeconds =
        typeof retryAfter === 'object' && retryAfter !== null
          ? (retryAfter as Record<string, unknown>).retry_after
          : undefined;

      const isRateLimited = errorCode === 429 || status === 429;
      if (isRateLimited) {
        if (isPositiveSafeInteger(retryAfterSeconds)) {
          return { outcome: 'rate_limited', retryAfterSeconds };
        }
        return { outcome: 'permanent_failure', code: 'invalid_request' };
      }

      const mapped = mapHttpStatus(typeof errorCode === 'number' ? errorCode : status);
      if (mapped !== undefined) {
        return mapped;
      }
      if (status >= 500 || errorCode >= 500) {
        return { outcome: 'ambiguous', reasonCode: 'unknown_response' };
      }
      return { outcome: 'permanent_failure', code: 'invalid_request' };
    }

    // No Telegram envelope: classify by HTTP status.
    const mapped = mapHttpStatus(status);
    if (mapped !== undefined) {
      return mapped;
    }
    if (status >= 200 && status < 300) {
      return { outcome: 'ambiguous', reasonCode: 'unknown_response' };
    }
    if (status >= 500) {
      return { outcome: 'ambiguous', reasonCode: 'unknown_response' };
    }
    if (status >= 400) {
      return { outcome: 'permanent_failure', code: 'unsupported' };
    }
    return { outcome: 'ambiguous', reasonCode: 'unknown_response' };
  }
}