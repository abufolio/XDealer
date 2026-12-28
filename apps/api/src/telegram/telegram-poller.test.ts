import { DEFAULT_TELEGRAM_POLLER_CONFIG } from './telegram-poller.types.js';
import { describe, expect, it, vi } from 'vitest';

import { TelegramModule } from './telegram.module.js';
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
    await poller.stop();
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
    await poller.stop();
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
    await poller.stop();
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
    await poller.stop();
    expect(poller.getStatus().lastProcessedAt).toBeNull();
  });
});

it('keeps stopping on drain timeout and completes after release', async () => {
  vi.useFakeTimers();
  let enter!: () => void;
  let release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  const runOnce = vi.fn(async () => {
    enter();
    await gate;
    return { kind: 'idle' };
  });
  const poller = new TelegramPollerService(makeInbox(), {} as TelegramChatRepository, {
    config: { ...DEFAULT_TELEGRAM_POLLER_CONFIG, shutdownDrainMs: 50 },
    handlerAvailable: () => true,
    workerFactory: () => ({ runOnce } as unknown as TelegramWorkerService),
  });
  try {
    await poller.start();
    await entered;
    const assertion = expect(poller.beforeApplicationShutdown()).rejects.toThrow('drain timed out');
    await vi.advanceTimersByTimeAsync(51);
    await assertion;
    expect(poller.state).toBe('stopping');
    await poller.start();
    expect(runOnce).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(poller.state).toBe('stopped');
    await poller.stop();
    expect(poller.state).toBe('stopped');
  } finally {
    release();
    vi.useRealTimers();
  }
});

it('keeps the module poller disabled without transport even when a handler is available', async () => {
  const module = TelegramModule.register({ enabled: true, poller: true, pollerHandlerAvailable: () => true });
  const provider = module.providers?.find(p => typeof p === 'object' && p.provide === TelegramPollerService);
  if (!provider || typeof provider !== 'object' || !('useFactory' in provider)) throw new Error('missing poller');
  const inbox = makeInbox();
  const poller: TelegramPollerService = provider.useFactory(inbox, {});
  try {
    await poller.onApplicationBootstrap();
    expect(poller.state).toBe('disabled');
    expect(inbox.finalizeExhausted).not.toHaveBeenCalled();
    expect(inbox.claimNext).not.toHaveBeenCalled();
  } finally {
    await poller.stop();
  }
});

it('drains active retention before reporting stopped', async () => {
  vi.useFakeTimers();
  let release!: () => void;
  const cleanup = new Promise<never[]>(resolve => { release = () => resolve([]); });
  const inbox = makeInbox({ cleanupTerminal: vi.fn().mockReturnValue(cleanup) });
  const chat = { cleanupExpiredChats: vi.fn() } as unknown as TelegramChatRepository;
  const runOnce = vi.fn().mockResolvedValue({ kind: 'idle' });
  const poller = new TelegramPollerService(inbox, chat, {
    config: { ...DEFAULT_TELEGRAM_POLLER_CONFIG, maintenanceIntervalMs: 10 },
    handlerAvailable: () => true,
    workerFactory: () => ({ runOnce } as unknown as TelegramWorkerService),
  });
  try {
    await poller.start();
    await vi.advanceTimersByTimeAsync(11);
    expect(inbox.cleanupTerminal).toHaveBeenCalledOnce();
    const drain = poller.beforeApplicationShutdown();
    await vi.advanceTimersByTimeAsync(100);
    expect(poller.state).toBe('stopping');
    release();
    await drain;
    expect(chat.cleanupExpiredChats).not.toHaveBeenCalled();
    expect(runOnce).toHaveBeenCalledOnce();
    expect(poller.state).toBe('stopped');
  } finally {
    release();
    vi.useRealTimers();
  }
});

it('bounds repeated dependency outages, resets after recovery and cancels backoff on concurrent stop', async () => {
  vi.useFakeTimers();
  const sweep = vi.fn().mockRejectedValue(new Error('simulated outage'));
  const runOnce = vi.fn().mockResolvedValue({ kind: 'idle' });
  const poller = new TelegramPollerService(makeInbox({ finalizeExhausted: sweep }), {} as TelegramChatRepository, {
    handlerAvailable: () => true, jitter: () => 0,
    workerFactory: () => ({ runOnce } as unknown as TelegramWorkerService),
  });
  try {
    await poller.start();
    await vi.advanceTimersByTimeAsync(0);
    for (const seconds of [1, 2, 4, 8, 16, 30, 30]) {
      const count = sweep.mock.calls.length;
      expect(poller.state).toBe('backoff');
      await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
      expect(sweep).toHaveBeenCalledTimes(count);
      await vi.advanceTimersByTimeAsync(1);
      expect(sweep).toHaveBeenCalledTimes(count + 1);
    }
    expect(runOnce).not.toHaveBeenCalled();
    sweep.mockResolvedValueOnce([]);
    await vi.advanceTimersByTimeAsync(30000);
    expect(runOnce).toHaveBeenCalledOnce();
    expect(poller.getStatus()).toMatchObject({
      state: 'idle', consecutiveInfrastructureFailures: 0, infrastructureFailureCount: 8,
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(poller.getStatus()).toMatchObject({ state: 'backoff', consecutiveInfrastructureFailures: 1 });
    await Promise.all([poller.stop(), poller.stop(), poller.beforeApplicationShutdown()]);
    expect(poller.state).toBe('stopped');
    expect(vi.getTimerCount()).toBe(0);
    expect(sweep).toHaveBeenCalledTimes(10);
  } finally {
    await poller.stop();
    vi.useRealTimers();
  }
});
