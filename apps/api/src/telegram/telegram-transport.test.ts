import { describe, expect, it } from 'vitest';

import { MockTelegramBotApiTransport } from './telegram-bot-api.transport.js';

describe('MockTelegramBotApiTransport', () => {
  it('returns a sent message result', async () => {
    const transport = new MockTelegramBotApiTransport().enqueueResult({
      outcome: 'message_sent',
      messageId: 42,
    });

    const result = await transport.sendMessage({ chatId: 1, text: 'hello' });

    expect(result).toEqual({ outcome: 'message_sent', messageId: 42 });
    expect(transport.calls).toHaveLength(1);
  });

  it('returns a callback answered result', async () => {
    const transport = new MockTelegramBotApiTransport().enqueueResult({
      outcome: 'callback_answered',
    });

    await expect(
      transport.answerCallbackQuery({ callbackQueryId: 'cb-1' }),
    ).resolves.toEqual({ outcome: 'callback_answered' });
  });

  it('simulates rate limiting with a validated retry delay', async () => {
    const transport = new MockTelegramBotApiTransport().enqueueResult({
      outcome: 'rate_limited',
      retryAfterSeconds: 30,
    });

    await expect(
      transport.sendMessage({ chatId: 1, text: 'hello' }),
    ).resolves.toEqual({ outcome: 'rate_limited', retryAfterSeconds: 30 });
  });

  it('simulates definite rejection', async () => {
    const transport = new MockTelegramBotApiTransport().enqueueResult({
      outcome: 'rejected',
      code: 'invalid_request',
    });

    await expect(
      transport.sendMessage({ chatId: 1, text: 'hello' }),
    ).resolves.toEqual({ outcome: 'rejected', code: 'invalid_request' });
  });

  it('simulates permanent failure', async () => {
    const transport = new MockTelegramBotApiTransport().enqueueResult({
      outcome: 'permanent_failure',
      code: 'unsupported',
    });

    await expect(
      transport.answerCallbackQuery({ callbackQueryId: 'cb-2' }),
    ).resolves.toEqual({ outcome: 'permanent_failure', code: 'unsupported' });
  });

  it('keeps ambiguous delivery distinct from rejection', async () => {
    const transport = new MockTelegramBotApiTransport()
      .enqueueResult({ outcome: 'rejected', code: 'invalid_request' })
      .enqueueResult({ outcome: 'ambiguous', reasonCode: 'timeout' });

    const first = await transport.sendMessage({ chatId: 1, text: 'a' });
    const second = await transport.sendMessage({ chatId: 1, text: 'b' });

    expect(first.outcome).toBe('rejected');
    expect(second.outcome).toBe('ambiguous');
  });

  it('uses a default sent result when no outcome is queued', async () => {
    const transport = new MockTelegramBotApiTransport();

    await expect(
      transport.sendMessage({ chatId: 2, text: 'default' }),
    ).resolves.toEqual({ outcome: 'message_sent', messageId: 1 });
  });

  it('uses a callback answered default for callback queries', async () => {
    const transport = new MockTelegramBotApiTransport();

    await expect(
      transport.answerCallbackQuery({ callbackQueryId: 'cb-default' }),
    ).resolves.toEqual({ outcome: 'callback_answered' });
  });

  it('prevents incompatible successful results by method', async () => {
    const transport = new MockTelegramBotApiTransport().enqueueResult({
      outcome: 'message_sent',
      messageId: 7,
    });

    await expect(
      transport.answerCallbackQuery({ callbackQueryId: 'cb-incompatible' }),
    ).rejects.toThrow();
  });

  it('rejects invalid queued results', () => {
    const transport = new MockTelegramBotApiTransport();

    expect(() =>
      transport.enqueueResult({ outcome: 'rate_limited', retryAfterSeconds: 0 } as never),
    ).toThrow();
  });
});