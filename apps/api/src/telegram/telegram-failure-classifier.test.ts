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

  it('classifies unknown as uncertain commit', () => {
    expect(classifyWorkerError(new Error('boom'))).toBe('uncertain_commit');
  });
});