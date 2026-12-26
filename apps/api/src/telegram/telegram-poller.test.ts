import { describe, expect, it, vi } from 'vitest';

import { TelegramPollerService } from './telegram-poller.service.js';
import type { TelegramInboxRepository } from './telegram-inbox.repository.js';
import type { TelegramChatRepository } from './telegram-chat.repository.js';
import type { TelegramWorkerService } from './telegram-worker.service.js';

function makeInbox(overrides: Record<string, unknown> = {}) {
  return {
    claimNext: vi.fn().mockResolvedValue(null),
    reclaimExpired: vi.fn().mockResolvedValue(null),
    finalizeExhausted: vi.fn().mockResolvedValue([]),
    cleanupTerminal: vi.fn().mockResolvedValue([]),
    ...overrides,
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
    expect(poller.state).toBe('stopped');
  });

  it('is idempotent start/stop', async () => {
    const inbox = makeInbox();
    const chat = {} as TelegramChatRepository;
    const worker = { runOnce: vi.fn().mockResolvedValue({ kind: 'idle' }) } as unknown as TelegramWorkerService;
    const poller = new TelegramPollerService(inbox, chat, {
      handlerAvailable: () => true,
      workerFactory: () => worker,
      sleep: async () => new Promise((resolve) => setTimeout(resolve, 1)),
    });
    await poller.start();
    await poller.start();
    expect(poller.state).not.toBe('disabled');
    await poller.stop();
    await poller.stop();
    expect(poller.state).toBe('stopped');
  });

  it('does not overlap runOnce and tracks concurrency', async () => {
    const inbox = makeInbox();
    const chat = {} as TelegramChatRepository;
    let active = 0;
    let maxActive = 0;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const worker = {
      runOnce: vi.fn().mockImplementation(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await gate;
        active -= 1;
        return { kind: 'idle' };
      }),
    } as unknown as TelegramWorkerService;
    const poller = new TelegramPollerService(inbox, chat, {
      handlerAvailable: () => true,
      workerFactory: () => worker,
      sleep: async () => new Promise((resolve) => setTimeout(resolve, 1)),
    });
    await poller.start();
    await new Promise((resolve) => setTimeout(resolve, 20));
    release?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await poller.stop();
    expect(maxActive).toBe(1);
  });

  it('uses injectable sleep cancellation for idle waits', async () => {
    const inbox = makeInbox();
    const chat = {} as TelegramChatRepository;
    const worker = { runOnce: vi.fn().mockResolvedValue({ kind: 'idle' }) } as unknown as TelegramWorkerService;
    let aborted = false;
    const sleep = (ms: number, signal?: AbortSignal) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        signal?.addEventListener('abort', () => {
          aborted = true;
          clearTimeout(timer);
          resolve();
        }, { once: true });
      });
    const poller = new TelegramPollerService(inbox, chat, {
      handlerAvailable: () => true,
      workerFactory: () => worker,
      sleep,
    });
    // Use default config shape by overriding only needed fields through cast is unsafe; instead use full config.
    await poller.start();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const start = Date.now();
    await poller.stop();
    expect(Date.now() - start).toBeLessThan(1000);
    expect(aborted).toBe(true);
  });

  it('records infrastructure backoff on returned infrastructure errors', async () => {
    const inbox = makeInbox();
    const chat = {} as TelegramChatRepository;
    const worker = { runOnce: vi.fn().mockResolvedValue({ kind: 'infrastructure_error' }) } as unknown as TelegramWorkerService;
    const captured: number[] = [];
    let releaseSleep: (() => void) | undefined;
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        captured.push(ms);
        releaseSleep = resolve;
      });
    const poller = new TelegramPollerService(inbox, chat, {
      handlerAvailable: () => true,
      workerFactory: () => worker,
      sleep,
      jitter: () => 0,
    });
    await poller.start();
    await new Promise((resolve) => setTimeout(resolve, 20));
    releaseSleep?.();
    await poller.stop().catch(() => undefined);
    expect(captured[0]).toBe(1000);
    expect(poller.getStatus().infrastructureFailureCount).toBeGreaterThanOrEqual(1);
  });

  it('records infrastructure backoff on thrown exceptions', async () => {
    const inbox = makeInbox();
    const chat = {} as TelegramChatRepository;
    const worker = { runOnce: vi.fn().mockRejectedValue(new Error('boom')) } as unknown as TelegramWorkerService;
    const captured: number[] = [];
    let releaseSleep: (() => void) | undefined;
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        captured.push(ms);
        releaseSleep = resolve;
      });
    const poller = new TelegramPollerService(inbox, chat, {
      handlerAvailable: () => true,
      workerFactory: () => worker,
      sleep,
      jitter: () => 0,
    });
    await poller.start();
    await new Promise((resolve) => setTimeout(resolve, 20));
    releaseSleep?.();
    await poller.stop().catch(() => undefined);
    expect(captured[0]).toBe(1000);
  });

  it('does not mark failed sweep as successful and counts infrastructure failure', async () => {
    const inbox = makeInbox({ finalizeExhausted: vi.fn().mockRejectedValue(new Error('db down')) });
    const chat = {} as TelegramChatRepository;
    const worker = { runOnce: vi.fn().mockResolvedValue({ kind: 'idle' }) } as unknown as TelegramWorkerService;
    const poller = new TelegramPollerService(inbox, chat, {
      handlerAvailable: () => true,
      workerFactory: () => worker,
      sleep: async () => new Promise((resolve) => setTimeout(resolve, 1)),
    });
    await poller.start();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await poller.stop();
    expect(worker.runOnce).not.toHaveBeenCalled();
    expect(poller.getStatus().infrastructureFailureCount).toBeGreaterThanOrEqual(1);
    expect(poller.getStatus().lastSuccessfulPollAt).toBeNull();
  });

  it('counts reclaimed rows', async () => {
    const inbox = makeInbox();
    const chat = {} as TelegramChatRepository;
    const worker = { runOnce: vi.fn().mockResolvedValue({ kind: 'processed', reclaimed: true }) } as unknown as TelegramWorkerService;
    let releaseSleep: (() => void) | undefined;
    const sleep = () =>
      new Promise<void>((resolve) => {
        releaseSleep = resolve;
      });
    const poller = new TelegramPollerService(inbox, chat, {
      handlerAvailable: () => true,
      workerFactory: () => worker,
      sleep,
    });
    await poller.start();
    await new Promise((resolve) => setTimeout(resolve, 20));
    releaseSleep?.();
    await poller.stop().catch(() => undefined);
    expect(poller.getStatus().reclaimedCount).toBeGreaterThanOrEqual(1);
  });

  it('does not update lastProcessedAt except after processed result', async () => {
    const inbox = makeInbox();
    const chat = {} as TelegramChatRepository;
    const worker = { runOnce: vi.fn().mockResolvedValue({ kind: 'failed', errorCode: 'x' }) } as unknown as TelegramWorkerService;
    let releaseSleep: (() => void) | undefined;
    const sleep = () =>
      new Promise<void>((resolve) => {
        releaseSleep = resolve;
      });
    const poller = new TelegramPollerService(inbox, chat, {
      handlerAvailable: () => true,
      workerFactory: () => worker,
      sleep,
    });
    await poller.start();
    await new Promise((resolve) => setTimeout(resolve, 20));
    releaseSleep?.();
    await poller.stop().catch(() => undefined);
    expect(poller.getStatus().lastProcessedAt).toBeNull();
  });
});