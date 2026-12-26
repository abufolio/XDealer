import 'reflect-metadata';

import { Prisma } from '../generated/prisma/client.js';
import { describe, expect, it } from 'vitest';

import { isDatabaseUnavailable } from './telegram-webhook.service.js';

describe('database-unavailability classification', () => {
  it('classifies connection refusal as unavailable', () => {
    const error = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' });
    expect(isDatabaseUnavailable(error)).toBe(true);
  });

  it('classifies relevant connection timeout as unavailable', () => {
    const error = Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' });
    expect(isDatabaseUnavailable(error)).toBe(true);
  });

  it('classifies Prisma initialization failure as unavailable', () => {
    const error = new Prisma.PrismaClientInitializationError('init failed', '1.0.0');
    expect(isDatabaseUnavailable(error)).toBe(true);
  });

  it('classifies connection pool exhaustion as unavailable', () => {
    const error = new Error('connection pool exhausted');
    expect(isDatabaseUnavailable(error)).toBe(true);
  });

  it('classifies relevant Prisma connection codes as unavailable', () => {
    for (const code of ['P1001', 'P1002', 'P1008', 'P1017', 'P2024']) {
      const error = new Prisma.PrismaClientKnownRequestError('msg', { code, clientVersion: '1.0.0' });
      expect(isDatabaseUnavailable(error)).toBe(true);
    }
  });

  it('classifies Prisma messages containing connection refused/timeout as unavailable', () => {
    const error = new Prisma.PrismaClientKnownRequestError("Can't reach database server at `localhost`:`5432`", {
      code: 'P1001',
      clientVersion: '1.0.0',
    });
    expect(isDatabaseUnavailable(error)).toBe(true);
  });

  it('does not classify ordinary validation errors as unavailable', () => {
    const error = new Error('invalid input syntax for type uuid');
    expect(isDatabaseUnavailable(error)).toBe(false);
  });

  it('does not classify programming errors as unavailable', () => {
    const error = new TypeError('Cannot read properties of undefined');
    expect(isDatabaseUnavailable(error)).toBe(false);
  });

  it('does not classify arbitrary messages containing generic database words as unavailable', () => {
    const error = new Error('database constraint failed during validation');
    expect(isDatabaseUnavailable(error)).toBe(false);
  });

  it('does not classify constraint violations as unavailable', () => {
    const error = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: '1.0.0',
    });
    expect(isDatabaseUnavailable(error)).toBe(false);
  });

  it('does not classify null/undefined as unavailable', () => {
    expect(isDatabaseUnavailable(null)).toBe(false);
    expect(isDatabaseUnavailable(undefined)).toBe(false);
  });
});
