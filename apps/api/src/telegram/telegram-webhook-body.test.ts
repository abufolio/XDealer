import { PassThrough, Readable } from 'node:stream';

import { describe, expect, it } from 'vitest';

import {
  TELEGRAM_WEBHOOK_MAX_BODY_BYTES,
  inspectTelegramDeclaredContentLength,
  readTelegramWebhookBody,
} from './telegram-webhook-body.js';

function bodyOf(size: number, fill = 0x61): Buffer {
  return Buffer.alloc(size, fill);
}

function streamChunks(chunks: readonly Buffer[]): Readable {
  let index = 0;
  return new Readable({
    read() {
      if (index < chunks.length) {
        this.push(chunks[index]);
        index += 1;
      } else {
        this.push(null);
      }
    },
  });
}

describe('inspectTelegramDeclaredContentLength', () => {
  it('accepts absent, zero and exact-limit lengths', () => {
    expect(inspectTelegramDeclaredContentLength([])).toEqual({ ok: true, length: null });
    expect(inspectTelegramDeclaredContentLength(['Content-Type', 'application/json'])).toEqual({
      ok: true,
      length: null,
    });
    expect(inspectTelegramDeclaredContentLength(['content-length', '0'])).toEqual({
      ok: true,
      length: 0,
    });
    expect(
      inspectTelegramDeclaredContentLength(['Content-Length', String(TELEGRAM_WEBHOOK_MAX_BODY_BYTES)]),
    ).toEqual({ ok: true, length: TELEGRAM_WEBHOOK_MAX_BODY_BYTES });
  });

  it('rejects a valid declared length above the limit before reading', () => {
    expect(
      inspectTelegramDeclaredContentLength([
        'Content-Length',
        String(TELEGRAM_WEBHOOK_MAX_BODY_BYTES + 1),
      ]),
    ).toEqual({ ok: false, reason: 'payload_too_large' });
    expect(inspectTelegramDeclaredContentLength(['Content-Length', '99999999999999999999999'])).toEqual({
      ok: false,
      reason: 'payload_too_large',
    });
  });

  it('rejects malformed or duplicate Content-Length headers', () => {
    for (const raw of [
      ['Content-Length', '12abc'],
      ['Content-Length', '-1'],
      ['Content-Length', ''],
      ['Content-Length', '1', 'Content-Length', '1'],
      ['Content-Length', '1', 'content-length', '2'],
      ['Content-Length'],
    ]) {
      expect(inspectTelegramDeclaredContentLength(raw)).toEqual({
        ok: false,
        reason: 'invalid_content_length',
      });
    }
  });
});

describe('readTelegramWebhookBody', () => {
  it('accepts 65,535 and 65,536 byte bodies and preserves bytes', async () => {
    for (const size of [65_535, 65_536]) {
      const bytes = bodyOf(size);
      const result = await readTelegramWebhookBody(streamChunks([bytes.subarray(0, 1000), bytes.subarray(1000)]), {
        declaredLength: size,
      });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.bytes.byteLength).toBe(size);
        expect(result.bytes.equals(bytes)).toBe(true);
      }
    }
  });

  it('rejects 65,537 bytes while streaming without destroying and cleans listeners', async () => {
    const stream = new PassThrough();
    const promise = readTelegramWebhookBody(stream);
    stream.write(bodyOf(30_000));
    stream.write(bodyOf(30_000));
    stream.write(bodyOf(5_537));
    const result = await promise;
    expect(result).toEqual({ ok: false, reason: 'payload_too_large' });
    expect(stream.destroyed).toBe(false);
    expect(stream.listenerCount('data')).toBe(0);
    stream.destroy();
  });

  it('rejects a declared length above the limit before reading or adding listeners', async () => {
    let readCalled = false;
    const stream = new Readable({
      read() {
        readCalled = true;
        this.push(bodyOf(1));
        this.push(null);
      },
    });
    const result = await readTelegramWebhookBody(stream, {
      declaredLength: String(TELEGRAM_WEBHOOK_MAX_BODY_BYTES + 1),
    });
    expect(result).toEqual({ ok: false, reason: 'payload_too_large' });
    expect(readCalled).toBe(false);
    expect(stream.listenerCount('data')).toBe(0);
    expect(stream.readableDidRead).toBe(false);
  });

  it('enforces the limit for chunked input with no declared length', async () => {
    const chunks = Array.from({ length: 66 }, () => bodyOf(1000));
    const result = await readTelegramWebhookBody(streamChunks(chunks));
    expect(result).toEqual({ ok: false, reason: 'payload_too_large' });
    const exact = await readTelegramWebhookBody(streamChunks(chunks.slice(0, 65)));
    expect(exact.ok && exact.bytes.byteLength).toBe(65_000);
  });

  it('counts bytes and preserves split multi-byte UTF-8 sequences', async () => {
    const utf8 = Buffer.from('{"text":"Привет 😀"}', 'utf8');
    const emojiStart = utf8.indexOf(Buffer.from('😀', 'utf8'));
    const chunks = [utf8.subarray(0, emojiStart + 1), utf8.subarray(emojiStart + 1, emojiStart + 2), utf8.subarray(emojiStart + 2)];
    const result = await readTelegramWebhookBody(streamChunks(chunks));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bytes.equals(utf8)).toBe(true);
      expect(result.bytes.toString('utf8')).toBe('{"text":"Привет 😀"}');
    }
  });

  it('reports aborted, errored, incomplete and early-closed input safely', async () => {
    const aborted = new PassThrough();
    const abortedPromise = readTelegramWebhookBody(aborted);
    aborted.write('{"partial":true');
    aborted.emit('aborted');
    expect(await abortedPromise).toEqual({ ok: false, reason: 'aborted' });

    const marker = 'synthetic-stream-error-marker';
    const errored = new PassThrough();
    const errorPromise = readTelegramWebhookBody(errored);
    errored.destroy(new Error(marker));
    const errorResult = await errorPromise;
    expect(errorResult).toEqual({ ok: false, reason: 'stream_error' });
    expect(JSON.stringify(errorResult)).not.toContain(marker);

    const short = await readTelegramWebhookBody(streamChunks([Buffer.from('abc')]), {
      declaredLength: 10,
    });
    expect(short).toEqual({ ok: false, reason: 'incomplete' });

    const closed = new PassThrough();
    const closePromise = readTelegramWebhookBody(closed);
    closed.write('abc');
    closed.destroy();
    expect(await closePromise).toEqual({ ok: false, reason: 'incomplete' });
  });

  it('rejects invalid declared lengths', async () => {
    const stream = new PassThrough();
    expect(await readTelegramWebhookBody(stream, { declaredLength: '10x' })).toEqual({
      ok: false,
      reason: 'invalid_content_length',
    });
    expect(await readTelegramWebhookBody(stream, { declaredLength: -1 })).toEqual({
      ok: false,
      reason: 'invalid_content_length',
    });
    expect(await readTelegramWebhookBody(stream, { declaredLength: 1.5 })).toEqual({
      ok: false,
      reason: 'invalid_content_length',
    });
    stream.destroy();
  });
});
