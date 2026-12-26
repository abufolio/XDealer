import { Injectable } from '@nestjs/common';

import { PassthroughHttpException } from '../common/passthrough.exception.js';
import { Prisma } from '../generated/prisma/client.js';
import { TELEGRAM_WEBHOOK_RESPONSES } from './telegram-webhook-ingress.js';
import { TelegramInboxRepository } from './telegram-inbox.repository.js';

@Injectable()
export class TelegramWebhookService {
  constructor(private readonly inbox: TelegramInboxRepository) {}

  async handle(result: unknown): Promise<{ readonly ok: true }> {
    if (typeof result !== 'object' || result === null) {
      throw new Error('Telegram webhook ingress result is missing.');
    }
    const kind = (result as { kind?: unknown }).kind;
    try {
      if (kind === 'accepted') {
        const event = (result as { event: unknown }).event;
        await this.inbox.acceptUpdate(event);
        return { ok: true };
      }
      if (kind === 'ignored') {
        const ignored = (result as { ignored: { updateId: number | null; reason: string } }).ignored;
        await this.inbox.acceptIgnoredUpdate({
          updateId: ignored.updateId,
          reason: ignored.reason as never,
        });
        return { ok: true };
      }
      throw new PassthroughHttpException(TELEGRAM_WEBHOOK_RESPONSES.invalidUpdate.body, 400);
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

export function isDatabaseUnavailable(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return true;
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (['P1001', 'P1002', 'P1008', 'P1017', 'P2024'].includes(error.code)) {
      return true;
    }
    return isDatabaseUnavailableMessage(error.message);
  }
  if (error instanceof Error) {
    const typed = error as Error & { code?: unknown; errno?: unknown };
    const code = typeof typed.code === 'string' ? typed.code.toUpperCase() : '';
    const errno = typeof typed.errno === 'string' ? typed.errno.toUpperCase() : '';
    if (['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN'].includes(code)) {
      return true;
    }
    if (['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT'].includes(errno)) {
      return true;
    }
    return isDatabaseUnavailableMessage(typed.message);
  }
    return false;
}

function isDatabaseUnavailableMessage(message: string): boolean {
  const text = message.toLowerCase();
  return /can't reach database server|connection (refused|terminated|timed out)|server (has closed|is not accepting)|pool (exhausted|timeout)|prismaclientinitializationerror/.test(
    text,
  );
}
