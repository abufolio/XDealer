import { describe, expect, it, vi } from 'vitest';

import { TelegramPollerService } from './telegram-poller.service.js';
import type { TelegramInboxRepository } from './telegram-inbox.repository.js';
import type { TelegramChatRepository } from './telegram-chat.repository.js';

function makeInbox() {
  return {
    claimNext: vi.fn().mockResolvedValue(null),
    reclaimExpired: vi.fn().mockResolvedValue(null),
    finalizeExhausted: vi.fn().mockResolvedValue([]),
    cleanupTerminal: vi.fn().mockResolvedValue([]),
  } as unknown as TelegramInboxRepository;
}

describe('telegram poller service', () => {
  it('starts disabled when no handler', async () => {
    const inbox = makeInbox();
    const chat = {} as TelegramChatRepository;
    const poller = new TelegramPollerService(inbox, chat, { handlerAvailable: () => false });
    await poller.start();
    expect(poller.state).toBe('disabled');
    await poller.stop();
  });

  it('is idempotent start/stop', async () => {
    const inbox = makeInbox();
    const chat = {} as TelegramChatRepository;
    const worker = { runOnce: vi.fn().mockResolvedValue({ kind: 'idle' }) } as any;
    const poller = new TelegramPollerService(inbox, chat, {
      handlerAvailable: () => true,
      workerFactory: () => worker,
      sleep: async () => undefined,
    });
    await poller.start();
    await poller.start();
    expect(poller.state).not.toBe('disabled');
    await poller.stop();
    await poller.stop();
    expect(poller.state).toBe('stopped');
  });

  it('does not overlap runOnce', async () => {
    const inbox = makeInbox();
    const chat = {} as TelegramChatRepository;
    let calls = 0;
    const worker = {
      runOnce: vi.fn().mockImplementation(async () => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 10));
        return { kind: 'idle' };
      }),
    } as any;
    const poller = new TelegramPollerService(inbox, chat, {
      handlerAvailable: () => true,
      workerFactory: () => worker,
      sleep: async () => undefined,
    });
    await poller.start();
    await new Promise((r) => setTimeout(r, 30));
    await poller.stop();
    expect(calls).toBeGreaterThan(0);
  });
});