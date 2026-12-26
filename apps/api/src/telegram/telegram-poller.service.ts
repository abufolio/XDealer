import { Injectable } from '@nestjs/common';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';

import type { TelegramInboxRepository } from './telegram-inbox.repository.js';
import type { TelegramChatRepository } from './telegram-chat.repository.js';
import type { TelegramWorkerService } from './telegram-worker.service.js';
import type { TelegramPollerConfig, TelegramPollerStatus, TelegramPollerLifecycleState } from './telegram-poller.types.js';
import { DEFAULT_TELEGRAM_POLLER_CONFIG } from './telegram-poller.types.js';
import { TelegramRetentionService } from './telegram-retention.service.js';
import {
  nextInfrastructureDelaySeconds,
  resetInfrastructureBackoff,
  incrementInfrastructureBackoff,
} from './telegram-infrastructure-backoff.js';

export interface TelegramPollerOptions {
  readonly config?: TelegramPollerConfig;
  readonly handlerAvailable?: () => boolean;
  readonly workerFactory?: () => TelegramWorkerService;
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly now?: () => Date;
  readonly jitter?: () => number;
}

@Injectable()
export class TelegramPollerService implements OnApplicationBootstrap, OnApplicationShutdown {
  readonly #inbox: TelegramInboxRepository;
  readonly #chat: TelegramChatRepository;
  readonly #config: TelegramPollerConfig;
  readonly #handlerAvailable: () => boolean;
  readonly #workerFactory: () => TelegramWorkerService;
  readonly #sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly #now: () => Date;
  readonly #jitter: () => number;
  readonly #retention: TelegramRetentionService;

  #state: TelegramPollerLifecycleState = 'disabled';
  #started = false;
  #stopped = false;
  #loopPromise: Promise<void> | null = null;
  #currentWorkPromise: Promise<void> | null = null;
  #inFlight = false;
  #worker: TelegramWorkerService | null = null;
  #infraState = { consecutiveFailures: 0 };
  #lastSuccessfulPollAt: Date | null = null;
  #lastProcessedAt: Date | null = null;
  #processedCount = 0;
  #ignoredCount = 0;
  #retryCount = 0;
  #failedCount = 0;
  #reclaimedCount = 0;
  #leaseLostCount = 0;
  #infrastructureFailureCount = 0;
  #maintenanceTimer: ReturnType<typeof setTimeout> | null = null;
  #maintenancePromise: Promise<void> | null = null;
  #maintenanceRunning = false;
  #currentSleepController: AbortController | null = null;
  #stopPromise: Promise<void> | null = null;

  constructor(
    inbox: TelegramInboxRepository,
    chat: TelegramChatRepository,
    options: TelegramPollerOptions = {},
  ) {
    this.#inbox = inbox;
    this.#chat = chat;
    this.#config = options.config ?? DEFAULT_TELEGRAM_POLLER_CONFIG;
    this.#handlerAvailable = options.handlerAvailable ?? (() => false);
    this.#workerFactory =
      options.workerFactory ??
      (() => {
        throw new Error('Telegram poller worker factory is not configured.');
      });
    this.#sleep =
      options.sleep ??
      (async (ms, signal) => {
        if (signal?.aborted) return;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
          }, ms);
          const onAbort = () => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
            resolve();
          };
          if (signal !== undefined) {
            signal.addEventListener('abort', onAbort, { once: true });
            if (signal.aborted) onAbort();
          }
        });
      });
    this.#now = options.now ?? (() => new Date());
    this.#jitter = options.jitter ?? (() => Math.floor(Math.random() * this.#config.infrastructureJitterMs));
    this.#retention = new TelegramRetentionService(inbox, chat, this.#config.cleanupBatchSize, this.#config.maxMaintenanceBatches);
  }

  get state(): TelegramPollerLifecycleState {
    return this.#state;
  }

  getStatus(): TelegramPollerStatus {
    return {
      state: this.#state,
      inFlight: this.#inFlight,
      consecutiveInfrastructureFailures: this.#infraState.consecutiveFailures,
      infrastructureFailureCount: this.#infrastructureFailureCount,
      lastSuccessfulPollAt: this.#lastSuccessfulPollAt,
      lastProcessedAt: this.#lastProcessedAt,
      processedCount: this.#processedCount,
      ignoredCount: this.#ignoredCount,
      retryCount: this.#retryCount,
      failedCount: this.#failedCount,
      reclaimedCount: this.#reclaimedCount,
      leaseLostCount: this.#leaseLostCount,
    };
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.start();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  async start(): Promise<void> {
    if (this.#started || this.#stopped || this.#stopPromise !== null) return;
    if (!this.#handlerAvailable()) {
      this.#state = 'disabled';
      return;
    }
    this.#started = true;
    this.#stopped = false;
    this.#state = 'starting';
    this.#worker = this.#workerFactory();
    this.#loopPromise = this.#runLoop();
    this.#scheduleMaintenance();
  }

  async stop(): Promise<void> {
    if (!this.#started) {
      this.#state = 'stopped';
      return;
    }
    if (this.#stopPromise !== null) {
      return this.#stopPromise;
    }
    this.#stopped = true;
    this.#state = 'stopping';
    this.#currentSleepController?.abort();
    if (this.#maintenanceTimer !== null) {
      clearTimeout(this.#maintenanceTimer);
      this.#maintenanceTimer = null;
    }

    const pending: Promise<void>[] = [];
    if (this.#loopPromise !== null) pending.push(this.#loopPromise);
    if (this.#currentWorkPromise !== null) pending.push(this.#currentWorkPromise);
    if (this.#maintenancePromise !== null) pending.push(this.#maintenancePromise);

    let drained = pending.length === 0;
    const completed = Promise.all(pending).then(() => {
      drained = true;
    });
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timeoutId = setTimeout(resolve, this.#config.shutdownDrainMs);
    });
    this.#stopPromise = (async () => {
      let timedOut = false;
      try {
        await Promise.race([completed, timeout]);
        if (!drained) {
          timedOut = true;
          throw new Error('Telegram poller shutdown drain timed out.');
        }
        this.#loopPromise = null;
        this.#currentWorkPromise = null;
        this.#maintenancePromise = null;
      } finally {
        if (timeoutId !== undefined) clearTimeout(timeoutId);
        if (!timedOut) {
          this.#started = false;
          this.#state = 'stopped';
        } else {
          // Keep started true to prevent restart while work remains active.
          this.#state = 'stopping';
        }
        this.#stopPromise = null;
      }
    })();
    return this.#stopPromise;
  }

  async #runLoop(): Promise<void> {
    this.#state = 'running';
    while (!this.#stopped) {
      let resultKind = 'idle';
      let sweepFailed = false;
      try {
        await this.#inbox.finalizeExhausted(this.#config.cleanupBatchSize);
      } catch {
        sweepFailed = true;
      }

      if (sweepFailed) {
        resultKind = 'infrastructure_error';
        incrementInfrastructureBackoff(this.#infraState);
        this.#infrastructureFailureCount += 1;
      } else if (!this.#stopped) {
        this.#inFlight = true;
        const work = (async () => {
          try {
            const worker = this.#worker as TelegramWorkerService;
            const result = await worker.runOnce();
            resultKind = result.kind;
            const successfulCycle =
              result.kind !== 'busy' &&
              result.kind !== 'lease_lost' &&
              result.kind !== 'uncertain_commit' &&
              result.kind !== 'infrastructure_error';
            if (result.kind === 'infrastructure_error') {
              incrementInfrastructureBackoff(this.#infraState);
              this.#infrastructureFailureCount += 1;
            }
            if (successfulCycle) {
              this.#lastSuccessfulPollAt = this.#now();
              resetInfrastructureBackoff(this.#infraState);
            }
            switch (result.kind) {
              case 'processed':
                this.#processedCount += 1;
                this.#lastProcessedAt = this.#now();
                break;
              case 'ignored':
                this.#ignoredCount += 1;
                break;
              case 'retry_scheduled':
                this.#retryCount += 1;
                break;
              case 'failed':
                this.#failedCount += 1;
                break;
              case 'lease_lost':
                this.#leaseLostCount += 1;
                break;
              default:
                break;
            }
            if (result.reclaimed === true) {
              this.#reclaimedCount += 1;
            }
          } catch {
            resultKind = 'infrastructure_error';
            incrementInfrastructureBackoff(this.#infraState);
            this.#infrastructureFailureCount += 1;
          } finally {
            this.#inFlight = false;
            this.#currentWorkPromise = null;
          }
        })();
        this.#currentWorkPromise = work;
        await work;
      }

      if (this.#stopped) break;

      if (resultKind === 'idle') {
        this.#state = 'idle';
        await this.#sleepFor(this.#config.idleIntervalMs);
        if (this.#stopped) continue;
        this.#state = 'running';
      } else if (resultKind === 'infrastructure_error') {
        this.#state = 'backoff';
        let delaySeconds: number;
        try {
          delaySeconds = nextInfrastructureDelaySeconds(this.#infraState, this.#jitter());
        } catch {
          delaySeconds = 30;
        }
        await this.#sleepFor(delaySeconds * 1000);
        if (this.#stopped) continue;
        this.#state = 'running';
      } else {
        let delayMs = 0;
        if (resultKind === 'busy' || resultKind === 'lease_lost') {
          delayMs = 250;
        } else if (resultKind === 'uncertain_commit') {
          delayMs = 1000;
        }
        await this.#sleepFor(delayMs);
        this.#state = 'running';
      }
    }
    if (this.#stopped && !this.#started) {
      this.#state = 'stopped';
    }
  }

  async #sleepFor(ms: number): Promise<void> {
    const controller = new AbortController();
    this.#currentSleepController = controller;
    try {
      await this.#sleep(ms, controller.signal);
    } finally {
      this.#currentSleepController = null;
    }
  }

  #scheduleMaintenance(): void {
    const tick = async (): Promise<void> => {
      if (this.#stopped) return;
      if (this.#maintenancePromise === null) {
        const promise = (async () => {
          this.#maintenanceRunning = true;
          try {
            await this.#retention.runOnce(() => this.#stopped);
          } catch {
            // Maintenance failure must not stop polling.
          } finally {
            this.#maintenanceRunning = false;
            this.#maintenancePromise = null;
          }
        })();
        this.#maintenancePromise = promise;
        await promise;
      }
      if (!this.#stopped) {
        this.#maintenanceTimer = setTimeout(() => {
          void tick();
        }, this.#config.maintenanceIntervalMs);
      }
    };
    this.#maintenanceTimer = setTimeout(() => {
      void tick();
    }, this.#config.maintenanceIntervalMs);
  }
}