import type { TelegramWebhookDurablyAcceptableResult } from './telegram-webhook-ingress.js';

export const TELEGRAM_WEBHOOK_INGRESS_CONTEXT = Symbol('xdealer.telegramWebhookIngress');

export interface TelegramWebhookRequestContext {
  readonly result: TelegramWebhookDurablyAcceptableResult;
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
  const result = (value as { result: unknown }).result;
  if (typeof result !== 'object' || result === null) {
    return undefined;
  }
  const kind = (result as { kind?: unknown }).kind;
  if (kind !== 'accepted' && kind !== 'ignored') {
    return undefined;
  }
  return { result: result as TelegramWebhookDurablyAcceptableResult };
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