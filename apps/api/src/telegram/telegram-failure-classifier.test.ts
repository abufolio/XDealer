import { describe, expect, it } from 'vitest';

import {
  TelegramWorkerIgnoredError,
  TelegramWorkerPermanentError,
  TelegramWorkerRetryableError,
  classifyWorkerError,
} from './telegram-failure-classifier.js';
import { TelegramLeaseLostError } from './telegram-repository.shared.js';
import { TelegramRepositoryValidationError } from './telegram-repository.shared.js';

describe('telegram failure classifier', () => {
  it('classifies lease lost', () => {
    expect(classifyWorkerError(new TelegramLeaseLostError())).toBe('lease_lost');
  });

  it('classifies retryable', () => {
    expect(classifyWorkerError(new TelegramWorkerRetryableError('boom'))).toBe('retry');
  });

  it('classifies permanent', () => {
    expect(classifyWorkerError(new TelegramWorkerPermanentError('boom'))).toBe('permanent');
  });

  it('classifies ignored', () => {
    expect(classifyWorkerError(new TelegramWorkerIgnoredError('linking_disabled'))).toBe('ignored');
  });

  it('classifies repository validation as invalid event', () => {
    expect(classifyWorkerError(new TelegramRepositoryValidationError('X'))).toBe('invalid_event');
  });

  it('classifies unknown as unexpected', () => {
    expect(classifyWorkerError(new Error('boom'))).toBe('unexpected');
  });

  it('classifies confirmed rollback before uncertain commit', () => {
    expect(classifyWorkerError({ stage: 'before_commit' })).toBe('confirmed_rollback');
    expect(classifyWorkerError({ rolledBack: true })).toBe('confirmed_rollback');
    expect(classifyWorkerError({ commitOutcome: 'rolled_back' })).toBe('confirmed_rollback');
  });

  it('classifies genuinely uncertain commit', () => {
    expect(classifyWorkerError({ stage: 'after_commit' })).toBe('uncertain_commit');
    expect(classifyWorkerError({ commitOutcome: 'uncertain' })).toBe('uncertain_commit');
  });
});
it('distinguishes acquisition expiry, statement timeout and other cancellation', () => {
  const error = (code: string, message: string) => Object.assign(new Error(message), { code });
  expect(classifyWorkerError(error('P2028', 'Unable to start a transaction in the given time.'))).toBe('retryable_transaction');
  expect(classifyWorkerError(error('P2028', 'Transaction already closed'))).toBe('unexpected');
  expect(classifyWorkerError(error('57014', 'canceling statement due to statement timeout'))).toBe('retryable_transaction');
  expect(classifyWorkerError(error('57014', 'user request'))).toBe('unexpected');
  expect(classifyWorkerError({ code: 'P2010', meta: {
    driverAdapterError: { cause: { originalCode: '40001' } },
  } })).toBe('retryable_transaction');
  expect(classifyWorkerError(Object.assign(new TelegramWorkerRetryableError('retry'), {
    commitOutcome: 'uncertain',
  }))).toBe('uncertain_commit');
});
