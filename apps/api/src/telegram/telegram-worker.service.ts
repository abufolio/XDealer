import { randomUUID } from 'node:crypto';

import type { TelegramInboxRepository } from './telegram-inbox.repository.js';
import type { TelegramChatRepository } from './telegram-chat.repository.js';
import type { TelegramInboxRow, TelegramLeaseFence } from './telegram-inbox.repository.js';
import { validateStoredEvent } from './telegram-worker-event.js';
import { computeRetryDelaySeconds, applyRetryAfter } from './telegram-retry-policy.js';
import {
  TelegramWorkerRetryableError,
  TelegramWorkerPermanentError,
  TelegramWorkerIgnoredError,
  classifyWorkerError,
} from './telegram-failure-classifier.js';
import type { TelegramBotApiTransport } from './telegram.types.js';

export type TelegramWorkerResult =
  | { readonly kind: 'idle' }
  | { readonly kind: 'busy' }
  | { readonly kind: 'processed' }
  | { readonly kind: 'ignored'; readonly reason: string }
  | { readonly kind: 'retry_scheduled'; readonly delaySeconds: number }
  | { readonly kind: 'failed'; readonly errorCode: string }
  | { readonly kind: 'lease_lost' }
  | { readonly kind: 'infrastructure_error' }
  | { readonly kind: 'uncertain_commit' };

export interface TelegramWorkerHandler {
  (
    tx: unknown,
    source: unknown,
    event: unknown,
  ): Promise<void>;
}

export interface TelegramWorkerOptions {
  readonly workerId?: string;
  readonly transport?: TelegramBotApiTransport;
  readonly handler?: TelegramWorkerHandler;
  readonly jitter?: () => number;
  readonly postCommitReply?: (event: unknown) => Promise<void>;
}

export class TelegramWorkerService {
  readonly #inbox: TelegramInboxRepository;
  readonly #chat: TelegramChatRepository;
  readonly #workerId: string;
  readonly #transport: TelegramBotApiTransport | undefined;
  readonly #handler: TelegramWorkerHandler;
  readonly #jitter: () => number;
  readonly #postCommitReply: ((event: unknown) => Promise<void>) | undefined;

  #running = false;
  #claimFirst = true;

  constructor(
    inbox: TelegramInboxRepository,
    chat: TelegramChatRepository,
    options: TelegramWorkerOptions = {},
  ) {
    this.#inbox = inbox;
    this.#chat = chat;
    this.#workerId = options.workerId ?? `worker-${randomUUID()}`;
    this.#transport = options.transport;
    this.#handler = options.handler ?? (async () => undefined);
    this.#jitter = options.jitter ?? (() => Math.floor(Math.random() * 1000));
    this.#postCommitReply = options.postCommitReply;
  }

  get workerId(): string {
    return this.#workerId;
  }

  async runOnce(): Promise<TelegramWorkerResult> {
    if (this.#running) {
      return { kind: 'busy' };
    }
    this.#running = true;
    try {
      return await this.#runOnceInner();
    } finally {
      this.#running = false;
    }
  }

  async #runOnceInner(): Promise<TelegramWorkerResult> {
    const firstClaim = this.#claimFirst;
    this.#claimFirst = !this.#claimFirst;

    let row: TelegramInboxRow | null = null;
    if (firstClaim) {
      row = await this.#inbox.claimNext(this.#workerId);
      if (row === null) {
        row = await this.#inbox.reclaimExpired(this.#workerId);
      }
    } else {
      row = await this.#inbox.reclaimExpired(this.#workerId);
      if (row === null) {
        row = await this.#inbox.claimNext(this.#workerId);
      }
    }

    if (row === null) {
      return { kind: 'idle' };
    }

    const fence: TelegramLeaseFence = {
      id: row.id,
      leaseOwner: row.leaseOwner as string,
      fencingToken: row.fencingToken,
    };

    // Stored event validation.
    let event: ReturnType<typeof validateStoredEvent>;
    try {
      event = validateStoredEvent(row);
    } catch {
      // Terminal failure for invalid stored data.
      try {
        const ok = await this.#inbox.fail({ ...fence, errorCode: 'telegram_stored_event_invalid' });
        if (!ok) {
          return { kind: 'lease_lost' };
        }
      } catch {
        return { kind: 'infrastructure_error' };
      }
      return { kind: 'failed', errorCode: 'telegram_stored_event_invalid' };
    }

    // Linking disabled during Phase 1B.
    if (event.kind === 'command.start.link') {
      try {
        const ok = await this.#inbox.ignore({ ...fence, reasonCode: 'linking_disabled' });
        if (!ok) {
          return { kind: 'lease_lost' };
        }
      } catch {
        return { kind: 'infrastructure_error' };
      }
      return { kind: 'ignored', reason: 'linking_disabled' };
    }

    // Process through transactional completion.
    try {
      await this.#inbox.completeWithDomain(fence, async (tx, source) => {
        await this.#handler(tx, source, event);
      });
    } catch (error) {
      const classification = classifyWorkerError(error);
      if (classification === 'lease_lost') {
        return { kind: 'lease_lost' };
      }
      if (classification === 'retry' && error instanceof TelegramWorkerRetryableError) {
        const attempt = row.attemptCount;
        let delay: number;
        try {
          const base = computeRetryDelaySeconds(
            Math.min(attempt, 4),
            this.#boundedJitter(),
          );
          if (base.terminal) {
            // Should not happen for attempts <5; fall through to fail.
            throw new Error('terminal');
          }
          delay = base.delaySeconds;
          if (error.retryAfterSeconds !== undefined) {
            delay = applyRetryAfter(delay, error.retryAfterSeconds);
          }
        } catch {
          // Unrepresentable delay: terminal review.
          try {
            const ok = await this.#inbox.fail({ ...fence, errorCode: 'telegram_retry_delay_unrepresentable' });
            if (!ok) return { kind: 'lease_lost' };
          } catch {
            return { kind: 'infrastructure_error' };
          }
          return { kind: 'failed', errorCode: 'telegram_retry_delay_unrepresentable' };
        }
        // If attempt is 5, terminal fail instead of retry.
        if (row.attemptCount >= 5) {
          try {
            const ok = await this.#inbox.fail({ ...fence, errorCode: error.errorCode || 'telegram_processing_failed' });
            if (!ok) return { kind: 'lease_lost' };
          } catch {
            return { kind: 'infrastructure_error' };
          }
          return { kind: 'failed', errorCode: error.errorCode || 'telegram_processing_failed' };
        }
        try {
          const ok = await this.#inbox.scheduleRetry({ ...fence, delaySeconds: delay, errorCode: error.errorCode || 'telegram_processing_failed' });
          if (!ok) {
            return { kind: 'lease_lost' };
          }
        } catch {
          return { kind: 'infrastructure_error' };
        }
        return { kind: 'retry_scheduled', delaySeconds: delay };
      }
      if (classification === 'ignored' && error instanceof TelegramWorkerIgnoredError) {
        try {
          const ok = await this.#inbox.ignore({ ...fence, reasonCode: error.reasonCode as never });
          if (!ok) return { kind: 'lease_lost' };
        } catch {
          return { kind: 'infrastructure_error' };
        }
        return { kind: 'ignored', reason: error.reasonCode };
      }
      if (classification === 'invalid_event') {
        try {
          const ok = await this.#inbox.fail({ ...fence, errorCode: 'telegram_stored_event_invalid' });
          if (!ok) return { kind: 'lease_lost' };
        } catch {
          return { kind: 'infrastructure_error' };
        }
        return { kind: 'failed', errorCode: 'telegram_stored_event_invalid' };
      }
      if (classification === 'permanent') {
        const code =
          error instanceof TelegramWorkerPermanentError
            ? error.errorCode
            : 'telegram_processing_failed';
        try {
          const ok = await this.#inbox.fail({ ...fence, errorCode: code });
          if (!ok) return { kind: 'lease_lost' };
        } catch {
          return { kind: 'infrastructure_error' };
        }
        return { kind: 'failed', errorCode: code };
      }
      // infrastructure or uncertain commit
      // Reconcile.
      try {
        const fresh = await this.#inboxRowById(row.id);
        if (fresh !== null && fresh.status === 'processed') {
          // Committed; do not repeat. No post-commit reply here (uncertain).
          return { kind: 'processed' };
        }
      } catch {
        // fall through
      }
      if (classification === 'infrastructure') {
        return { kind: 'infrastructure_error' };
      }
      return { kind: 'uncertain_commit' };
    }

    // Successful processing.
    if (this.#postCommitReply) {
      try {
        await this.#postCommitReply(event);
      } catch {
        // Keep processed; record safe operational evidence only.
        // No retry, no status change.
      }
    }
    // Transport post-commit not driven here; handler owns transport calls if any.
    return { kind: 'processed' };
  }

  #boundedJitter(): number {
    const value = this.#jitter();
    if (!Number.isInteger(value) || value < 0 || value > 999) {
      return 0;
    }
    return value;
  }

  async #inboxRowById(id: string): Promise<TelegramInboxRow | null> {
    return this.#inbox.findById(id);
  }
}