import { describe, expect, it } from 'vitest';

import {
  MockTelegramBotApiTransport,
} from './telegram-bot-api.transport.js';

describe('MockTelegramBotApiTransport', () => {
  it('returns queued success', async () => {
    const transport = new MockTelegramBotApiTransport().enqueueResult({
      outcome: 'sent',
      messageId: 42,
    });

    const result = await transport.sendMessage({ chatId: 1, text: 'hello' });

    expect(result).toEqual({ outcome: 'sent', messageId: 42 });
    expect(transport.calls).toHaveLength(1);
  });

  it('simulates rate limiting', async () => {
    const transport = new MockTelegramBotApiTransport().enqueueResult({
      outcome: 'rate_limited',
      retryAfterSeconds: 30,
    });

    await expect(
      transport.sendMessage({ chatId: 1, text: 'hello' }),
    ).resolves.toMatchObject({ outcome: 'rate_limited', retryAfterSeconds: 30 });
  });

  it('keeps ambiguous delivery distinct from rejected delivery', async () => {
    const transport = new MockTelegramBotApiTransport()
      .enqueueResult({ outcome: 'rejected', code: 'bad_request' })
      .enqueueResult({ outcome: 'ambiguous', reason: 'timeout' });

    const first = await transport.sendMessage({ chatId: 1, text: 'a' });
    const second = await transport.sendMessage({ chatId: 1, text: 'b' });

    expect(first.outcome).toBe('rejected');
    expect(second.outcome).toBe('ambiguous');
  });

  it('simulates permanent failure', async () => {
    const transport = new MockTelegramBotApiTransport().enqueueResult({
      outcome: 'failed',
      code: 'network_error',
    });

    await expect(
      transport.answerCallbackQuery({ callbackQueryId: 'cb-1' }),
    ).resolves.toMatchObject({ outcome: 'failed', code: 'network_error' });
  });

  it('uses a default success when no outcome is queued', async () => {
    const transport = new MockTelegramBotApiTransport();

    await expect(
      transport.sendMessage({ chatId: 2, text: 'default' }),
    ).resolves.toMatchObject({ outcome: 'sent' });
  });
});