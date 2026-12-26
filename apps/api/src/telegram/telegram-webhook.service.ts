import { Injectable } from '@nestjs/common';

import { PassthroughHttpException } from '../common/passthrough.exception.js';
import { Prisma } from '../generated/prisma/client.js';
import { TELEGRAM_WEBHOOK_RESPONSES } from './telegram-webhook-ingress.js';
import { TelegramInboxRepository } from './telegram-inbox.repository.js';
import type { TelegramWebhookIngressResult } from './telegram-webhook-ingress.js';

@Injectable()
export class TelegramWebhookService {
  constructor(private readonly inbox: TelegramInboxRepository) {}

  async handle(result: TelegramWebhookIngressResult): Promise<{ readonly ok: true }> {
    try {
      if (result.kind === 'accepted') {
        await this.inbox.acceptUpdate(result.event);
      } else if (result.kind === 'ignored') {
        await this.inbox.acceptIgnoredUpdate({
          updateId: result.ignored.updateId,
          reason: result.ignored.reason,
        });
      }
      return { ok: true };
    } catch (error) {
      if (isDatabaseUnavailable(error)) {
        throw new PassthroughHttpException(
          TELEGRAM_WEBHOOK_RESPONSES.acceptanceUnavailable.body,
          503,
        );
      }
      throw error;
    }
  }
}

function isDatabaseUnavailable(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return true;
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return ['P1001', 'P1002', 'P1008', 'P1017', 'P2024'].includes(error.code);
  }
  if (error instanceof Error) {
    const text = error.message.toLowerCase();
    return /database|postgres|connection|connect|timeout|econnrefused|prisma|can't reach/.test(
      text,
    );
  }
  return false;
}