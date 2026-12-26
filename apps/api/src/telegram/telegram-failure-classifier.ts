import { isDatabaseUnavailable } from './telegram-webhook.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { TelegramIdentityConflictError } from './telegram-repository.shared.js';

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
  | 'retryable_transaction'
  | 'permanent'
  | 'ignored'
  | 'lease_lost'
  | 'invalid_event'
  | 'identity_conflict'
  | 'infrastructure'
  | 'confirmed_rollback'
  | 'uncertain_commit'
  | 'unexpected'
  | 'post_commit_transport';

const DATABASE_UNAVAILABLE_CODES = new Set([
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
]);

const IDENTITY_CONFLICT_CODES = new Set(['P2002']);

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
  // TelegramRepositoryValidationError
  if (error instanceof Error && error.name === 'TelegramRepositoryValidationError') {
    return 'invalid_event';
  }
  if (error instanceof TelegramIdentityConflictError) {
    return 'identity_conflict';
  }

  const typed = error as { code?: unknown; commitOutcome?: unknown; stage?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : '';
  const commitOutcome = typed?.commitOutcome;
  const stage = typed?.stage;

  if (isDatabaseUnavailable(error)) {
    return 'infrastructure';
  }
  if (DATABASE_UNAVAILABLE_CODES.has(code)) {
    return 'infrastructure';
  }
  if (IDENTITY_CONFLICT_CODES.has(code)) {
    return 'identity_conflict';
  }

  if (commitOutcome === 'uncertain') {
    return 'uncertain_commit';
  }
  if (commitOutcome === 'rolled_back') {
    return 'retryable_transaction';
  }
  if (stage === 'post_commit') {
    return 'post_commit_transport';
  }

  // Confirmed rollback marker.
  if (typed && (typed as { rolledBack?: boolean }).rolledBack === true) {
    return 'confirmed_rollback';
  }

  if (error instanceof Error) {
    return 'unexpected';
  }
  return 'unexpected';
}

export function isInfrastructureError(error: unknown): boolean {
  const kind = classifyWorkerError(error);
  return kind === 'infrastructure';
}

export type { Prisma };