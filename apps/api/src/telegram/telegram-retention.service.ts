import type { TelegramInboxRepository } from './telegram-inbox.repository.js';
import type { TelegramChatRepository } from './telegram-chat.repository.js';

export interface RetentionMaintenanceResult {
  readonly inboxDeleted: number;
  readonly chatsDeleted: number;
}

export class TelegramRetentionService {
  readonly #inbox: TelegramInboxRepository;
  readonly #chat: TelegramChatRepository;
  readonly #batchSize: number;
  readonly #maxBatches: number;
  #running = false;

  constructor(
    inbox: TelegramInboxRepository,
    chat: TelegramChatRepository,
    batchSize = 100,
    maxBatches = 10,
  ) {
    this.#inbox = inbox;
    this.#chat = chat;
    this.#batchSize = batchSize;
    this.#maxBatches = maxBatches;
  }

  async runOnce(isCancelled?: () => boolean): Promise<RetentionMaintenanceResult> {
    if (this.#running) {
      return { inboxDeleted: 0, chatsDeleted: 0 };
    }
    this.#running = true;
    let inboxDeleted = 0;
    let chatsDeleted = 0;
    try {
      for (let i = 0; i < this.#maxBatches; i += 1) {
        if (isCancelled?.() === true) break;
        const deleted = await this.#inbox.cleanupTerminal(this.#batchSize);
        inboxDeleted += deleted.length;
        if (deleted.length < this.#batchSize) break;
      }
      for (let i = 0; i < this.#maxBatches; i += 1) {
        if (isCancelled?.() === true) break;
        const deleted = await this.#chat.cleanupExpiredChats(this.#batchSize);
        chatsDeleted += deleted.length;
        if (deleted.length < this.#batchSize) break;
      }
    } finally {
      this.#running = false;
    }
    return { inboxDeleted, chatsDeleted };
  }

  get isRunning(): boolean {
    return this.#running;
  }
}