/* eslint-disable @typescript-eslint/no-explicit-any */

import { TELEGRAM_WEBHOOK_RESPONSES } from './telegram-webhook-ingress.js';
import { validateTelegramWebhookIngress } from './telegram-webhook-ingress.js';
import { setTelegramWebhookContext } from './telegram-webhook.context.js';

const PROCESSED = Symbol('xdealer.telegramWebhookProcessed');

function pathnameOf(request: any): string {
  const url = typeof request.url === 'string' ? request.url : '';
  const question = url.indexOf('?');
  return question === -1 ? url : url.slice(0, question);
}

export function createTelegramWebhookIngressMiddleware(
  configuredSecret: string | undefined,
  ownerUserId?: unknown,
): (request: any, response: any, next: (error?: unknown) => void) => void {
  return (request, response, next) => {
    if (request.method !== 'POST' || pathnameOf(request) !== '/api/v1/telegram/webhook') {
      next();
      return;
    }

    const target = request as Record<symbol, unknown>;
    if (target[PROCESSED] === true) {
      response.status(400).json(TELEGRAM_WEBHOOK_RESPONSES.invalidUpdate.body);
      return;
    }
    target[PROCESSED] = true;

    void (async () => {
      try {
        const result = await validateTelegramWebhookIngress({
          rawHeaders: request.rawHeaders,
          body: request,
          configuredSecret,
          ownerUserId,
        });

        if (result.kind === 'rejected') {
          response.status(result.response.status).json(result.response.body);
          return;
        }
        if (result.kind === 'unauthorized') {
          response.status(200).json(result.response.body);
          return;
        }

        setTelegramWebhookContext(request, { result });
        next();
      } catch {
        response.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error.' } });
      }
    })();
  };
}