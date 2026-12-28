import { isDatabaseUnavailable } from './telegram-webhook.service.js';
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
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
]);

const IDENTITY_CONFLICT_CODES = new Set(['P2002']);

export function classifyWorkerError(error: unknown): TelegramWorkerFailureKind {
  const typed = error as {
    code?: unknown;
    meta?: { code?: unknown; driverAdapterError?: { cause?: { originalCode?: unknown } } };
    cause?: { originalCode?: unknown };
    commitOutcome?: unknown;
    stage?: unknown;
    rolledBack?: unknown;
  } | null;
  const code = typeof typed?.code === 'string' ? typed.code : '';
  const commitOutcome = typed?.commitOutcome;
  const stage = typeof typed?.stage === 'string' ? typed.stage : undefined;
  const rolledBack = typed?.rolledBack === true;

  const sqlState = code === 'P2010'
    ? typed?.meta?.driverAdapterError?.cause?.originalCode ?? typed?.meta?.code
    : typed?.cause?.originalCode ?? code;
  // Never replay when the commit outcome is unknown, even with a nested SQL error.
  if (stage === 'after_commit' || commitOutcome === 'uncertain' ||
      sqlState === '40003' || sqlState === '08007') return 'uncertain_commit';
  if (stage === 'post_commit') return 'post_commit_transport';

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

  // Pool acquisition failed before a transaction could start.
  if (code === 'P2024') return 'retryable_transaction';
  // The pg adapter can expose backend termination as a nested SQLSTATE
  // or a disconnected client with no code. Never terminalize that claim.
  const message = error instanceof Error ? error.message : '';
  if (sqlState === '57P01' ||
      (sqlState === '55000' && /database ".+" is not currently accepting connections/i.test(message)) ||
      message === 'Client has encountered a connection error and is not queryable' ||
      isDatabaseUnavailable(error)) {
    return 'infrastructure';
  }
  if (DATABASE_UNAVAILABLE_CODES.has(code)) {
    return 'infrastructure';
  }
  if (IDENTITY_CONFLICT_CODES.has(code)) {
    return 'identity_conflict';
  }

  // A before-commit failure is a confirmed rollback and remains retryable.
  if (stage === 'before_commit' || commitOutcome === 'rolled_back' || rolledBack) {
    return 'confirmed_rollback';
  }
  if (code === 'P2034' || sqlState === '40001' || sqlState === '40P01' || sqlState === '55P03') {
    return 'retryable_transaction';
  }
  if (sqlState === '57014' && /canceling statement due to statement timeout/i.test(message)) {
    return 'retryable_transaction';
  }
  if (code === 'P2028' &&
      /on an expired transaction|unable to start a transaction in the given time/i.test(message)) {
    return 'retryable_transaction';
  }
  return 'unexpected';
}
