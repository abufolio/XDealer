import type { Readable } from 'node:stream';

/** Maximum accepted Telegram webhook body size in bytes (64 KiB). */
export const TELEGRAM_WEBHOOK_MAX_BODY_BYTES = 65_536;

export type TelegramDeclaredContentLengthResult =
  | { readonly ok: true; readonly length: number | null }
  | { readonly ok: false; readonly reason: 'invalid_content_length' | 'payload_too_large' };

export type TelegramBodyReadFailureReason =
  | 'payload_too_large'
  | 'invalid_content_length'
  | 'aborted'
  | 'stream_error'
  | 'incomplete';

export type TelegramBodyReadResult =
  | { readonly ok: true; readonly bytes: Buffer }
  | { readonly ok: false; readonly reason: TelegramBodyReadFailureReason };

function collectRawHeaderValues(
  rawHeaders: readonly string[],
  headerName: string,
): { readonly wellFormed: boolean; readonly values: readonly string[] } {
  if (!Array.isArray(rawHeaders) || rawHeaders.length % 2 !== 0) {
    return { wellFormed: false, values: [] };
  }
  const wanted = headerName.toLowerCase();
  const values: string[] = [];
  for (let index = 0; index < rawHeaders.length; index += 2) {
    const name = rawHeaders[index];
    if (typeof name === 'string' && name.toLowerCase() === wanted) {
      const value = rawHeaders[index + 1];
      values.push(typeof value === 'string' ? value : '');
    }
  }
  return { wellFormed: true, values };
}

/**
 * Parse Content-Length from raw headers before any body read starts.
 * A single value above the limit is rejected without touching the stream.
 */
export function inspectTelegramDeclaredContentLength(
  rawHeaders: readonly string[],
  maxBytes = TELEGRAM_WEBHOOK_MAX_BODY_BYTES,
): TelegramDeclaredContentLengthResult {
  const collected = collectRawHeaderValues(rawHeaders, 'content-length');
  if (!collected.wellFormed || collected.values.length > 1) {
    return { ok: false, reason: 'invalid_content_length' };
  }
  const raw = collected.values[0];
  if (raw === undefined) {
    return { ok: true, length: null };
  }
  const trimmed = raw.trim();
  if (!/^[0-9]+$/.test(trimmed)) {
    return { ok: false, reason: 'invalid_content_length' };
  }
  const value = BigInt(trimmed);
  if (value > BigInt(maxBytes)) {
    return { ok: false, reason: 'payload_too_large' };
  }
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { ok: false, reason: 'payload_too_large' };
  }
  return { ok: true, length: Number(value) };
}

function normalizeDeclaredLength(
  declaredLength: number | string | null | undefined,
  maxBytes: number,
): TelegramDeclaredContentLengthResult {
  if (declaredLength === undefined || declaredLength === null) {
    return { ok: true, length: null };
  }
  if (typeof declaredLength === 'string') {
    const trimmed = declaredLength.trim();
    if (!/^[0-9]+$/.test(trimmed)) {
      return { ok: false, reason: 'invalid_content_length' };
    }
    const value = BigInt(trimmed);
    if (value > BigInt(maxBytes) || value > BigInt(Number.MAX_SAFE_INTEGER)) {
      return { ok: false, reason: 'payload_too_large' };
    }
    return { ok: true, length: Number(value) };
  }
  if (!Number.isSafeInteger(declaredLength) || declaredLength < 0) {
    return { ok: false, reason: 'invalid_content_length' };
  }
  if (declaredLength > maxBytes) {
    return { ok: false, reason: 'payload_too_large' };
  }
  return { ok: true, length: declaredLength };
}

export interface TelegramBodyReadOptions {
  readonly declaredLength?: number | string | null;
  readonly maxBytes?: number;
}

/**
 * Read raw bytes from a Node HTTP stream with a hard byte limit.
 *
 * - A valid declared length above the limit fails before listeners are added.
 * - Actual bytes are counted while streaming, independent of Content-Length.
 * - On overflow the stream is paused, listeners are removed and the bytes are
 *   dropped. The stream/socket is not destroyed so the caller can still write
 *   a reliable 413 response and drain the request separately.
 * - Aborted, errored, early-closed and short declared-length input return a
 *   safe failure reason without exposing body or error text.
 */
export function readTelegramWebhookBody(
  stream: Readable,
  options: TelegramBodyReadOptions = {},
): Promise<TelegramBodyReadResult> {
  const maxBytes = options.maxBytes ?? TELEGRAM_WEBHOOK_MAX_BODY_BYTES;
  const declared = normalizeDeclaredLength(options.declaredLength, maxBytes);
  if (!declared.ok) {
    return Promise.resolve({ ok: false, reason: declared.reason });
  }
  const expected = declared.length;

  return new Promise<TelegramBodyReadResult>((resolve) => {
    let settled = false;
    let ended = false;
    let total = 0;
    const chunks: Buffer[] = [];

    const cleanup = (): void => {
      stream.removeListener('data', onData);
      stream.removeListener('end', onEnd);
      stream.removeListener('error', onError);
      stream.removeListener('aborted', onAborted);
      stream.removeListener('close', onClose);
    };

    const finish = (result: TelegramBodyReadResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      if (!result.ok) {
        chunks.length = 0;
      }
      resolve(result);
    };

    function onData(chunk: Buffer | Uint8Array | string): void {
      if (settled) {
        return;
      }
      const buffer = Buffer.isBuffer(chunk)
        ? chunk
        : typeof chunk === 'string'
          ? Buffer.from(chunk, 'utf8')
          : Buffer.from(chunk);
      total += buffer.byteLength;
      if (total > maxBytes) {
        chunks.length = 0;
        const pause = (stream as { pause?: () => unknown }).pause;
        if (typeof pause === 'function') {
          pause.call(stream);
        }
        finish({ ok: false, reason: 'payload_too_large' });
        return;
      }
      chunks.push(buffer);
    }

    function onEnd(): void {
      if (settled) {
        return;
      }
      ended = true;
      if (expected !== null && total !== expected) {
        finish({ ok: false, reason: 'incomplete' });
        return;
      }
      finish({ ok: true, bytes: Buffer.concat(chunks, total) });
    }

    function onError(): void {
      finish({ ok: false, reason: 'stream_error' });
    }

    function onAborted(): void {
      finish({ ok: false, reason: 'aborted' });
    }

    function onClose(): void {
      if (!settled && !ended) {
        finish({ ok: false, reason: 'incomplete' });
      }
    }

    stream.on('data', onData);
    stream.on('end', onEnd);
    stream.on('error', onError);
    stream.on('aborted', onAborted);
    stream.on('close', onClose);
  });
}
