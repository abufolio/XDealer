import type { TelegramWebhookIngressResult } from './telegram-webhook-ingress.js';

export const TELEGRAM_WEBHOOK_INGRESS_CONTEXT = Symbol('xdealer.telegramWebhookIngress');

export interface TelegramWebhookRequestContext {
  readonly result: TelegramWebhookIngressResult;
}

export function getTelegramWebhookContext(
  request: unknown,
): TelegramWebhookRequestContext | undefined {
  if (typeof request !== 'object' || request === null) {
    return undefined;
  }
  const value = Reflect.get(request, TELEGRAM_WEBHOOK_INGRESS_CONTEXT);
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  if (!('result' in value)) {
    return undefined;
  }
  return value as TelegramWebhookRequestContext;
}

export function setTelegramWebhookContext(
  request: unknown,
  context: TelegramWebhookRequestContext,
): void {
  if (typeof request !== 'object' || request === null) {
    return;
  }
  Object.defineProperty(request, TELEGRAM_WEBHOOK_INGRESS_CONTEXT, {
    value: context,
    writable: false,
    configurable: false,
    enumerable: false,
  });
}