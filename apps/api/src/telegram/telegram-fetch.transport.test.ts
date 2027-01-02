import { describe, expect, it, vi } from 'vitest';

import { FetchTelegramBotApiTransport } from './telegram-fetch.transport.js';

describe('FetchTelegramBotApiTransport request_contact', () => {
  it('sends a reply keyboard with request_contact', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 }));
    const transport = new FetchTelegramBotApiTransport({ botToken: 'token', fetch: fetchMock });
    const result = await transport.sendMessage({
      chatId: 1,
      text: 'Please share your contact.',
      replyKeyboard: { requestContact: true },
    });
    expect(result.outcome).toBe('message_sent');
    const init = (fetchMock as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]?.[1] as { body?: string } | undefined;
    const body = JSON.parse(String(init?.body));
    expect(body.reply_markup.keyboard[0][0].request_contact).toBe(true);
  });
});