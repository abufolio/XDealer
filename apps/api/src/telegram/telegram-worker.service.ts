import { randomUUID } from 'node:crypto';

import type { Prisma } from '../generated/prisma/client.js';
import type { TelegramInboxRepository } from './telegram-inbox.repository.js';
import type { TelegramChatRepository } from './telegram-chat.repository.js';
import type { TelegramInboxRow, TelegramLeaseFence, TelegramInboxCompletionSource } from './telegram-inbox.repository.js';
import { getPhase1bMessage } from './telegram-bot-ux.js';
import { bigintToSafeNumber, validateStoredEvent } from './telegram-worker-event.js';
import type { TelegramWorkerStoredEvent } from './telegram-worker-event.js';
import { computeRetryDelaySeconds, applyRetryAfter, TELEGRAM_RETRY_MAX_ATTEMPTS } from './telegram-retry-policy.js';
import {
  TelegramWorkerRetryableError,
  TelegramWorkerPermanentError,
  TelegramWorkerIgnoredError,
  classifyWorkerError,
} from './telegram-failure-classifier.js';
import type { TelegramBotApiTransport, TelegramSendMessageRequest, TelegramAnswerCallbackQueryRequest } from './telegram.types.js';
import { TelegramOwnerPolicy } from './telegram-owner-policy.js';
import type { TelegramReplyPlan } from './telegram-bot-ux.js';

export type TelegramWorkerResult =
  | { readonly kind: 'idle'; readonly reclaimed?: boolean }
  | { readonly kind: 'busy'; readonly reclaimed?: boolean }
  | { readonly kind: 'processed'; readonly reclaimed?: boolean }
  | { readonly kind: 'ignored'; readonly reason: string; readonly reclaimed?: boolean }
  | { readonly kind: 'retry_scheduled'; readonly delaySeconds: number; readonly reclaimed?: boolean }
  | { readonly kind: 'failed'; readonly errorCode: string; readonly reclaimed?: boolean }
  | { readonly kind: 'lease_lost'; readonly reclaimed?: boolean }
  | { readonly kind: 'infrastructure_error'; readonly reclaimed?: boolean }
  | { readonly kind: 'uncertain_commit'; readonly reclaimed?: boolean };

export type TelegramReplyIntent =
  | {
      readonly kind: 'sendMessage';
      readonly request: TelegramSendMessageRequest;
    }
  | {
      readonly kind: 'answerCallbackQuery';
      readonly request: TelegramAnswerCallbackQueryRequest;
    };

export interface TelegramWorkerHandlerResult {
  readonly replyIntent?: TelegramReplyIntent;
  readonly replyPlan?: TelegramReplyPlan;
}

export type TelegramWorkerHandler = (
  tx: Prisma.TransactionClient,
  source: TelegramInboxCompletionSource,
  event: TelegramWorkerStoredEvent,
) => Promise<TelegramWorkerHandlerResult | void>;

export interface TelegramWorkerOptions {
  readonly workerId?: string;
  readonly transport?: TelegramBotApiTransport;
  readonly handler?: TelegramWorkerHandler;
  readonly ownerUserId?: unknown;
  readonly ownerPolicy?: TelegramOwnerPolicy;
  readonly jitter?: () => number;
  readonly postCommitReply?: (event: TelegramWorkerStoredEvent) => Promise<void>;
  readonly log?: (message: string) => void;
}

export class TelegramWorkerService {
  readonly #inbox: TelegramInboxRepository;
  readonly #chat: TelegramChatRepository;
  readonly #workerId: string;
  readonly #transport: TelegramBotApiTransport | undefined;
  readonly #handler: TelegramWorkerHandler | undefined;
  readonly #ownerPolicy: TelegramOwnerPolicy | undefined;
  readonly #jitter: () => number;
  readonly #postCommitReply: ((event: TelegramWorkerStoredEvent) => Promise<void>) | undefined;
  readonly #log: (message: string) => void;

  #running = false;
  #claimFirst = true;
  #lastClaimWasReclaim = false;

  constructor(
    inbox: TelegramInboxRepository,
    chat: TelegramChatRepository,
    options: TelegramWorkerOptions = {},
  ) {
    this.#inbox = inbox;
    this.#chat = chat;
    this.#workerId = options.workerId ?? `worker-${randomUUID()}`;
    this.#transport = options.transport;
    this.#handler = options.handler;
    this.#ownerPolicy =
      options.ownerPolicy ??
      (options.ownerUserId === undefined ? undefined : new TelegramOwnerPolicy(options.ownerUserId));
    this.#jitter = options.jitter ?? (() => Math.floor(Math.random() * 1000));
    this.#postCommitReply = options.postCommitReply;
    this.#log = options.log ?? (() => undefined);
  }

  get workerId(): string {
    return this.#workerId;
  }

  get hasHandler(): boolean {
    return this.#handler !== undefined;
  }

  async runOnce(): Promise<TelegramWorkerResult> {
    // Missing handler: no claim, no reclaim, no attempt increment.
    if (this.#handler === undefined) {
      return { kind: 'idle' };
    }
    if (this.#running) {
      return { kind: 'busy' };
    }
    this.#running = true;
    this.#lastClaimWasReclaim = false;
    try {
      const result = await this.#runOnceInner();
      if (
        this.#lastClaimWasReclaim &&
        result.kind !== 'idle' &&
        result.kind !== 'busy' &&
        result.kind !== 'infrastructure_error' &&
        result.kind !== 'uncertain_commit'
      ) {
        return { ...result, reclaimed: true } as TelegramWorkerResult;
      }
      return result;
    } finally {
      this.#running = false;
    }
  }

  async #runOnceInner(): Promise<TelegramWorkerResult> {
    const firstClaim = this.#claimFirst;
    this.#claimFirst = !this.#claimFirst;

    let row: TelegramInboxRow | null = null;
    let claimedByReclaim = false;
    try {
      if (firstClaim) {
        row = await this.#inbox.claimNext(this.#workerId);
        if (row === null) {
          row = await this.#inbox.reclaimExpired(this.#workerId);
          claimedByReclaim = row !== null;
        }
      } else {
        row = await this.#inbox.reclaimExpired(this.#workerId);
        claimedByReclaim = row !== null;
        if (row === null) {
          row = await this.#inbox.claimNext(this.#workerId);
          claimedByReclaim = false;
        }
      }
    } catch {
      return { kind: 'infrastructure_error' };
    }

    if (row === null) {
      return { kind: 'idle' };
    }
    this.#lastClaimWasReclaim = claimedByReclaim;

    const fence: TelegramLeaseFence = {
      id: row.id,
      leaseOwner: row.leaseOwner as string,
      fencingToken: row.fencingToken,
    };

    // Stored event validation.
    let event: TelegramWorkerStoredEvent;
    try {
      event = validateStoredEvent(row);
    } catch {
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

    // Owner-only authorization is enforced before any domain mutation or reply.
    if (this.#ownerPolicy !== undefined) {
      const authorization = this.#ownerPolicy.authorizeUpdate({
        message: {
          from: { id: Number(event.telegramUserId), is_bot: false },
          chat: { id: Number(event.telegramChatId), type: 'private' },
        },
      });
      if (!authorization.allowed) {
        try {
          const ok = await this.#inbox.fail({
            ...fence,
            errorCode: 'telegram_owner_unauthorized',
          });
          if (!ok) {
            return { kind: 'lease_lost' };
          }
        } catch {
          return { kind: 'infrastructure_error' };
        }
        return { kind: 'failed', errorCode: 'telegram_owner_unauthorized' };
      }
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
      // The fenced ignore has committed. No token consumption or chat mutation.
      if (this.#transport) {
        try {
          const chatId = bigintToSafeNumber(event.telegramChatId, 'TELEGRAM_CHAT_ID');
          const chat = await this.#chat.findByTelegramChatId(chatId);
          const locale = chat?.telegramUserId === event.telegramUserId ? chat.language : null;
          const reply = await this.#transport.sendMessage({
            chatId,
            text: getPhase1bMessage('linkingDisabled', locale ?? 'uz-Latn'),
          });
          if (reply.outcome !== 'message_sent') this.#log('telegram_post_commit_transport_nonfatal');
        } catch {
          this.#log('telegram_post_commit_transport_exception');
        }
      }
      return { kind: 'ignored', reason: 'linking_disabled' };
    }

    // Refresh once before acquiring a transaction, never while holding the row lock.
    // Completion still checks owner, fencing token and database time.
    try {
      if (!(await this.#inbox.renewLease(fence))) return { kind: 'lease_lost' };
    } catch {
      return { kind: 'infrastructure_error' };
    }
    const handler = this.#handler as TelegramWorkerHandler;
    let domainReturned = false;
    let handlerResult: TelegramWorkerHandlerResult | void;
    try {
      handlerResult = await this.#inbox.completeWithDomain(fence, async (tx, source) => {
        const result = await handler(tx, source, event);
        domainReturned = true;
        return result;
      });
    } catch (error) {
      const classification = classifyWorkerError(error);
      if (classification === 'lease_lost') {
        return { kind: 'lease_lost' };
      }
      if (classification === 'retry' && error instanceof TelegramWorkerRetryableError) {
        // Terminal attempt cap checked BEFORE computing delay.
        if (row.attemptCount >= TELEGRAM_RETRY_MAX_ATTEMPTS) {
          try {
            const ok = await this.#inbox.fail({ ...fence, errorCode: error.errorCode || 'telegram_processing_failed' });
            if (!ok) return { kind: 'lease_lost' };
          } catch {
            return { kind: 'infrastructure_error' };
          }
          return { kind: 'failed', errorCode: error.errorCode || 'telegram_processing_failed' };
        }
        let delay: number;
        try {
          const base = computeRetryDelaySeconds(
            Math.min(row.attemptCount, TELEGRAM_RETRY_MAX_ATTEMPTS - 1),
            this.#boundedJitter(),
          );
          if (base.terminal) {
            throw new Error('terminal');
          }
          delay = base.delaySeconds;
          if (error.retryAfterSeconds !== undefined) {
            delay = applyRetryAfter(delay, error.retryAfterSeconds);
          }
        } catch {
          try {
            const ok = await this.#inbox.fail({ ...fence, errorCode: 'telegram_retry_delay_unrepresentable' });
            if (!ok) return { kind: 'lease_lost' };
          } catch {
            return { kind: 'infrastructure_error' };
          }
          return { kind: 'failed', errorCode: 'telegram_retry_delay_unrepresentable' };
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
      if (
        classification === 'retryable_transaction' ||
        classification === 'confirmed_rollback'
      ) {
        if (row.attemptCount >= TELEGRAM_RETRY_MAX_ATTEMPTS) {
          try {
            const ok = await this.#inbox.fail({ ...fence, errorCode: 'telegram_processing_failed' });
            if (!ok) return { kind: 'lease_lost' };
          } catch {
            return { kind: 'infrastructure_error' };
          }
          return { kind: 'failed', errorCode: 'telegram_processing_failed' };
        }
        let delay: number;
        try {
          const base = computeRetryDelaySeconds(
            Math.min(row.attemptCount, TELEGRAM_RETRY_MAX_ATTEMPTS - 1),
            this.#boundedJitter(),
          );
          if (base.terminal) throw new Error('terminal');
          delay = base.delaySeconds;
        } catch {
          try {
            const ok = await this.#inbox.fail({ ...fence, errorCode: 'telegram_retry_delay_unrepresentable' });
            if (!ok) return { kind: 'lease_lost' };
          } catch {
            return { kind: 'infrastructure_error' };
          }
          return { kind: 'failed', errorCode: 'telegram_retry_delay_unrepresentable' };
        }
        try {
          const ok = await this.#inbox.scheduleRetry({ ...fence, delaySeconds: delay, errorCode: 'telegram_processing_failed' });
          if (!ok) return { kind: 'lease_lost' };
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
      if (classification === 'identity_conflict') {
        try {
          const ok = await this.#inbox.fail({ ...fence, errorCode: 'telegram_identity_conflict' });
          if (!ok) return { kind: 'lease_lost' };
        } catch {
          return { kind: 'infrastructure_error' };
        }
        return { kind: 'failed', errorCode: 'telegram_identity_conflict' };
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
      // An unrecognized finalization/commit error needs reconciliation.
      if (classification === 'unexpected' && !domainReturned) {
        try {
          const ok = await this.#inbox.fail({ ...fence, errorCode: 'telegram_processing_failed' });
          if (!ok) return { kind: 'lease_lost' };
        } catch {
          return { kind: 'infrastructure_error' };
        }
        return { kind: 'failed', errorCode: 'telegram_processing_failed' };
      }
      // infrastructure or uncertain commit: reconcile.
      try {
        const fresh = await this.#inbox.findById(row.id);
        if (fresh !== null && fresh.status === 'processed') {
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

    // Successful processing. Post-commit reply plan dispatch.
    const intent = handlerResult && typeof handlerResult === 'object' ? handlerResult.replyIntent : undefined;
    const plan: TelegramReplyPlan | undefined =
      handlerResult && typeof handlerResult === 'object' && handlerResult.replyPlan !== undefined
        ? handlerResult.replyPlan
        : intent !== undefined
          ? intent.kind === 'sendMessage'
            ? { kind: 'sendMessage', message: intent.request }
            : { kind: 'answerCallbackQuery', callback: intent.request }
          : undefined;
    // A typed reply plan is authoritative. When a plan exists, the legacy
    // callback is never invoked, even if transport is unavailable.
    const planProvided = plan !== undefined;
    if (planProvided && plan.kind !== 'none' && this.#transport) {
      try {
        if (this.#ownerPolicy && plan.kind !== 'sendMessage' &&
            (event.kind !== 'callback.language' || event.callbackQueryId !== plan.callback.callbackQueryId)) {
          this.#log('telegram_post_commit_transport_destination_denied');
        } else if (plan.kind === 'sendMessage' && this.#ownerPolicy?.isConfigured && !this.#ownerPolicy.isOwner(plan.message.chatId)) {
          this.#log('telegram_post_commit_transport_destination_denied');
        } else if (plan.kind === 'sendMessage') {
          const result = await this.#transport.sendMessage(plan.message);
          if (result.outcome !== 'message_sent') {
            this.#log('telegram_post_commit_transport_nonfatal');
          }
        } else if (plan.kind === 'answerCallbackQuery') {
          const result = await this.#transport.answerCallbackQuery(plan.callback);
          if (result.outcome !== 'callback_answered') {
            this.#log('telegram_post_commit_transport_nonfatal');
          }
        } else if (plan.kind === 'answerThenSend') {
          const answer = await this.#transport.answerCallbackQuery(plan.callback);
          if (answer.outcome !== 'callback_answered') {
            this.#log('telegram_post_commit_transport_nonfatal');
            // Do not resend or replay after ambiguous/rate-limited ack.
          } else if (this.#ownerPolicy?.isConfigured && !this.#ownerPolicy.isOwner(plan.message.chatId)) {
            this.#log('telegram_post_commit_transport_destination_denied');
          } else {
            const message = await this.#transport.sendMessage(plan.message);
            if (message.outcome !== 'message_sent') {
              this.#log('telegram_post_commit_transport_nonfatal');
            }
          }
        }
      } catch {
        this.#log('telegram_post_commit_transport_exception');
      }
    } else if (!planProvided && this.#postCommitReply) {
      try {
        await this.#postCommitReply(event);
      } catch {
        // Keep processed; no retry.
      }
    }
    return { kind: 'processed' };
  }

  #boundedJitter(): number {
    const value = this.#jitter();
    if (!Number.isInteger(value) || value < 0 || value > 999) {
      return 0;
    }
    return value;
  }
}