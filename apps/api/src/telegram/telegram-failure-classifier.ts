import { isDatabaseUnavailable } from './telegram-webhook.service.js';
import type { Prisma } from '../generated/prisma/client.js';

export class TelegramWorkerRetryableError extends Error {
  constructor(
    readonly errorCode: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(errorCode);
    this.name = 'TelegramWorkerRetryableError';
  }
}

export class TelegramWorkerPermanentError extends Error {
  constructor(readonly errorCode: string) {
    super(errorCode);
    this.name = 'TelegramWorkerPermanentError';
  }
}

export class TelegramWorkerIgnoredError extends Error {
  constructor(readonly reasonCode: string) {
    super(reasonCode);
    this.name = 'TelegramWorkerIgnoredError';
  }
}

export type TelegramWorkerFailureKind =
  | 'retry'
  | 'permanent'
  | 'ignored'
  | 'lease_lost'
  | 'invalid_event'
  | 'infrastructure'
  | 'uncertain_commit';

export function classifyWorkerError(error: unknown): TelegramWorkerFailureKind {
  if (error instanceof Error && error.name === 'TelegramLeaseLostError') {
    return 'lease_lost';
  }
  if (error instanceof TelegramWorkerRetryableError) {
    return 'retry';
  }
  if (error instanceof TelegramWorkerPermanentError) {
    return 'permanent';
  }
  if (error instanceof TelegramWorkerIgnoredError) {
    return 'ignored';
  }
  if (error instanceof Error && error.name === 'TelegramRepositoryValidationError') {
    return 'invalid_event';
  }
  if (isDatabaseUnavailable(error)) {
    return 'infrastructure';
  }
  if (error instanceof Error) {
    const typed = error as Error & { code?: unknown };
    const code = typeof typed.code === 'string' ? typed.code : '';
    if (code.startsWith('P') || code === 'ECONNRESET') {
      return 'infrastructure';
    }
  }
  return 'uncertain_commit';
}

export function isInfrastructureError(error: unknown): boolean {
  return classifyWorkerError(error) === 'infrastructure';
}

// Keep Prisma import referenced for type safety in callers.
export type { Prisma };