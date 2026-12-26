import { Injectable } from '@nestjs/common';

import type { TelegramInboxRepository } from './telegram-inbox.repository.js';
import type { TelegramChatRepository } from './telegram-chat.repository.js';
import type { TelegramWorkerService } from './telegram-worker.service.js';
import type { TelegramPollerConfig, TelegramPollerStatus, TelegramPollerLifecycleState } from './telegram-poller.types.js';
import { DEFAULT_TELEGRAM_POLLER_CONFIG } from './telegram-poller.types.js';
import { TelegramRetentionService } from './telegram-retention.service.js';
import { nextInfrastructureDelaySeconds, resetInfrastructureBackoff, incrementInfrastructureBackoff } from './telegram-infrastructure-backoff.js';

export interface TelegramPollerOptions {
  readonly config?: TelegramPollerConfig;
  readonly handlerAvailable?: () => boolean;
  readonly workerFactory?: () => TelegramWorkerService;
  readonly sleep?: (ms: number, signal?: { cancelled: boolean }) => Promise<void>;
  readonly now?: () => Date;
  readonly jitter?: () => number;
}

@Injectable()
export class TelegramPollerService {
  readonly #inbox: TelegramInboxRepository;
  readonly #chat: TelegramChatRepository;
  readonly #config: TelegramPollerConfig;
  readonly #handlerAvailable: () => boolean;
  readonly #workerFactory: () => TelegramWorkerService;
  readonly #sleep: (ms: number, signal?: { cancelled: boolean }) => Promise<void>;
  readonly #now: () => Date;
  readonly #jitter: () => number;
  readonly #retention: TelegramRetentionService;

  #state: TelegramPollerLifecycleState = 'disabled';
  #started = false;
  #stopped = false;
  #loopPromise: Promise<void> | null = null;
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
  #maintenanceTimer: ReturnType<typeof setTimeout> | null = null;
  #maintenanceRunning = false;
  #cancelSleep = { cancelled: false };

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
    this.#sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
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

  async start(): Promise<void> {
    if (this.#started) return;
    if (!this.#handlerAvailable()) {
      this.#state = 'disabled';
      return; // fail closed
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
    this.#stopped = true;
    this.#state = 'stopping';
    this.#cancelSleep.cancelled = true;
    if (this.#maintenanceTimer !== null) {
      clearTimeout(this.#maintenanceTimer);
      this.#maintenanceTimer = null;
    }
    if (this.#loopPromise !== null) {
      await this.#loopPromise;
    }
    this.#started = false;
    this.#state = 'stopped';
  }

  async #runLoop(): Promise<void> {
    this.#state = 'running';
    while (!this.#stopped) {
      // finalize exhausted sweep before claim cycle
      try {
        await this.#inbox.finalizeExhausted(this.#config.cleanupBatchSize);
      } catch {
        // infra failure handled below
      }

      if (this.#stopped) break;
      this.#inFlight = true;
      let resultKind: string;
      try {
        const worker = this.#worker as TelegramWorkerService;
        const result = await worker.runOnce();
        resultKind = result.kind;
        this.#lastSuccessfulPollAt = this.#now();
        resetInfrastructureBackoff(this.#infraState);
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
      } catch {
        resultKind = 'infrastructure_error';
        incrementInfrastructureBackoff(this.#infraState);
      } finally {
        this.#inFlight = false;
      }

      if (this.#stopped) break;

      if (resultKind === 'idle') {
        this.#state = 'idle';
        this.#cancelSleep = { cancelled: false };
        await this.#sleep(this.#config.idleIntervalMs, this.#cancelSleep);
        if (this.#cancelSleep.cancelled) continue;
        this.#state = 'running';
      } else if (resultKind === 'infrastructure_error') {
        this.#state = 'backoff';
        const delay = nextInfrastructureDelaySeconds(this.#infraState, this.#jitter());
        this.#cancelSleep = { cancelled: false };
        await this.#sleep(delay * 1000, this.#cancelSleep);
        if (this.#cancelSleep.cancelled) continue;
        this.#state = 'running';
      } else {
        // yield to event loop under sustained traffic
        this.#cancelSleep = { cancelled: false };
        await this.#sleep(0, this.#cancelSleep);
        this.#state = 'running';
      }
    }
    this.#state = 'stopped';
  }

  #scheduleMaintenance(): void {
    const tick = async (): Promise<void> => {
      if (this.#stopped) return;
      if (!this.#maintenanceRunning) {
        this.#maintenanceRunning = true;
        try {
          await this.#retention.runOnce();
        } catch {
          // maintenance failure must not terminate worker
        } finally {
          this.#maintenanceRunning = false;
        }
      }
      if (!this.#stopped) {
        this.#maintenanceTimer = setTimeout(tick, this.#config.maintenanceIntervalMs);
      }
    };
    this.#maintenanceTimer = setTimeout(tick, this.#config.maintenanceIntervalMs);
  }
}