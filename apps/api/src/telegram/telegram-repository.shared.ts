import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';

export const TELEGRAM_INBOX_MAX_ATTEMPTS = 5 as const;
export const TELEGRAM_LEASE_SECONDS = 30 as const;
export const TELEGRAM_CLEANUP_BATCH_SIZE = 100 as const;

export const TELEGRAM_DIRECT_IGNORED_REASONS = [
  'unsupported_update_type',
  'unsupported_chat_type',
  'unsupported_message',
  'unsupported_command',
  'unsupported_callback',
] as const;

export const TELEGRAM_WORKER_IGNORED_REASONS = [
  ...TELEGRAM_DIRECT_IGNORED_REASONS,
  'linking_disabled',
] as const;

export type TelegramDirectIgnoredReason = (typeof TELEGRAM_DIRECT_IGNORED_REASONS)[number];
export type TelegramWorkerIgnoredReason = (typeof TELEGRAM_WORKER_IGNORED_REASONS)[number];

export type TelegramDbClient = PrismaService | Prisma.TransactionClient;

/** Snapshot of the inbox row whose lease is being finalized in the current transaction. */
export interface TelegramInboxCompletionSource {
  readonly id: string;
  readonly updateId: bigint;
  readonly updateType: string;
  readonly schemaVersion: number;
  readonly eventType: string | null;
  readonly telegramUserId: bigint | null;
  readonly telegramChatId: bigint | null;
  readonly callbackQueryId: string | null;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly leaseOwner: string;
  readonly fencingToken: bigint;
}

export interface TelegramCompletionBinding {
  readonly inboxId: string;
  readonly updateId: bigint;
  readonly leaseOwner: string;
  readonly fencingToken: bigint;
}

/** Only completeWithDomain registers a binding for its transaction. */
const activeCompletionBindings = new WeakMap<object, TelegramCompletionBinding>();

export function registerTelegramCompletionBinding(
  tx: object,
  binding: TelegramCompletionBinding,
): void {
  if (activeCompletionBindings.has(tx)) {
    throw new Error('Telegram completion binding already exists for this transaction.');
  }
  activeCompletionBindings.set(tx, binding);
}

export function getTelegramCompletionBinding(
  tx: object,
): TelegramCompletionBinding | undefined {
  return activeCompletionBindings.get(tx);
}

export function clearTelegramCompletionBinding(tx: object): void {
  activeCompletionBindings.delete(tx);
}

export class TelegramRepositoryValidationError extends Error {
  constructor(
    readonly code: string,
    message = 'Invalid Telegram repository input.',
  ) {
    super(message);
    this.name = 'TelegramRepositoryValidationError';
  }
}

export class TelegramLeaseLostError extends Error {
  constructor() {
    super('Telegram inbox lease was lost before finalization.');
    this.name = 'TelegramLeaseLostError';
  }
}

export class TelegramIdentityConflictError extends Error {
  constructor() {
    super('Telegram chat identity conflicts with an existing row.');
    this.name = 'TelegramIdentityConflictError';
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const WORKER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const SAFE_ERROR_CODE_PATTERN = /^[a-z][a-z0-9_.-]{0,79}$/;
const CHALLENGE_HASH_PATTERN = /^[0-9a-f]{64}$/;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function assertSafePositiveInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new TelegramRepositoryValidationError(`TELEGRAM_${field}_INVALID`);
  }
  return value;
}

export function assertPositiveBigInt(value: unknown, field: string): bigint {
  if (typeof value !== 'bigint' || value <= 0n || value > 9223372036854775807n) {
    throw new TelegramRepositoryValidationError(`TELEGRAM_${field}_INVALID`);
  }
  return value;
}

export function assertUuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new TelegramRepositoryValidationError(`TELEGRAM_${field}_INVALID`);
  }
  return value;
}

export function assertWorkerId(value: unknown): string {
  if (typeof value !== 'string' || !WORKER_ID_PATTERN.test(value)) {
    throw new TelegramRepositoryValidationError('TELEGRAM_LEASE_OWNER_INVALID');
  }
  return value;
}

export function assertSafeErrorCode(value: unknown): string {
  if (typeof value !== 'string' || !SAFE_ERROR_CODE_PATTERN.test(value)) {
    throw new TelegramRepositoryValidationError('TELEGRAM_ERROR_CODE_INVALID');
  }
  return value;
}

export function assertChallengeHash(value: unknown): string {
  if (typeof value !== 'string' || !CHALLENGE_HASH_PATTERN.test(value)) {
    throw new TelegramRepositoryValidationError('TELEGRAM_CHALLENGE_HASH_INVALID');
  }
  return value;
}

export function assertBatchSize(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > TELEGRAM_CLEANUP_BATCH_SIZE) {
    throw new TelegramRepositoryValidationError('TELEGRAM_BATCH_SIZE_INVALID');
  }
  return value;
}

export function assertDelaySeconds(value: unknown): number {
  const maxSeconds = 366 * 24 * 60 * 60;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > maxSeconds) {
    throw new TelegramRepositoryValidationError('TELEGRAM_RETRY_DELAY_INVALID');
  }
  return value;
}

export function parseBigIntColumn(value: unknown): bigint {
  if (typeof value === 'bigint') {
    return value;
  }
  if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    return BigInt(value);
  }
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return BigInt(value);
  }
  throw new Error('Unexpected BIGINT value from PostgreSQL.');
}

export function parseDateColumn(value: unknown): Date {
  if (value instanceof Date) {
    return value;
  }
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  throw new Error('Unexpected TIMESTAMPTZ value from PostgreSQL.');
}

export function parseNullableDateColumn(value: unknown): Date | null {
  return value === null || value === undefined ? null : parseDateColumn(value);
}

export function parseNullableString(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new Error('Unexpected string column value from PostgreSQL.');
  }
  return value;
}

export function parseString(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('Unexpected text column value from PostgreSQL.');
  }
  return value;
}

export function parseNumberColumn(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed)) {
      return parsed;
    }
  }
  throw new Error('Unexpected INTEGER value from PostgreSQL.');
}

export function parseJsonObject(value: unknown): Readonly<Record<string, unknown>> {
  if (!isRecord(value)) {
    throw new Error('Unexpected JSONB value from PostgreSQL.');
  }
  return value;
}
