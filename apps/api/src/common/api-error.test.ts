import { describe, expect, it } from 'vitest';

import {
  INTERNAL_ERROR_MESSAGE,
  codeForStatus,
  createErrorEnvelope,
  messageForStatus,
} from './api-error.js';

describe('codeForStatus', () => {
  it('maps the documented generic codes', () => {
    expect(codeForStatus(400)).toBe('VALIDATION_FAILED');
    expect(codeForStatus(401)).toBe('AUTH_INVALID_TOKEN');
    expect(codeForStatus(403)).toBe('AUTH_FORBIDDEN');
    expect(codeForStatus(404)).toBe('RESOURCE_NOT_FOUND');
    expect(codeForStatus(429)).toBe('RATE_LIMITED');
    expect(codeForStatus(500)).toBe('INTERNAL_ERROR');
    expect(codeForStatus(503)).toBe('DEPENDENCY_UNAVAILABLE');
  });

  it('uses a neutral placeholder where the documentation has no generic code', () => {
    expect(codeForStatus(409)).toBe('HTTP_409');
    expect(codeForStatus(422)).toBe('HTTP_422');
    expect(codeForStatus(418)).toBe('HTTP_418');
  });
});

describe('messageForStatus', () => {
  it('never exposes an internal message for a 5xx status', () => {
    expect(messageForStatus(500)).toBe(INTERNAL_ERROR_MESSAGE);
    expect(messageForStatus(502)).toBe(INTERNAL_ERROR_MESSAGE);
  });

  it('returns a safe client message for a 4xx status', () => {
    expect(messageForStatus(404)).toBe('Resource not found.');
  });
});

describe('createErrorEnvelope', () => {
  it('builds the documented envelope', () => {
    const envelope = createErrorEnvelope({
      status: 400,
      message: 'Request validation failed.',
      requestId: 'req_1',
      timestamp: '2026-12-03T10:15:30.000Z',
      details: [{ field: 'price', issue: 'min' }],
    });

    expect(envelope).toEqual({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Request validation failed.',
        details: [{ field: 'price', issue: 'min' }],
        requestId: 'req_1',
        timestamp: '2026-12-03T10:15:30.000Z',
      },
    });
  });

  it('omits empty details', () => {
    const envelope = createErrorEnvelope({
      status: 500,
      message: INTERNAL_ERROR_MESSAGE,
      requestId: 'req_1',
      details: [],
      timestamp: '2026-12-03T10:15:30.000Z',
    });

    expect('details' in envelope.error).toBe(false);
  });

  it('takes an explicit code over the status default', () => {
    const envelope = createErrorEnvelope({
      status: 409,
      code: 'OFFER_DUPLICATE',
      message: 'Duplicate offer.',
      requestId: 'req_1',
    });

    expect(envelope.error.code).toBe('OFFER_DUPLICATE');
  });

  it('stamps an ISO-8601 UTC timestamp', () => {
    const envelope = createErrorEnvelope({
      status: 404,
      message: 'Resource not found.',
      requestId: 'req_1',
    });

    expect(envelope.error.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});
