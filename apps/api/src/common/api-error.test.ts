import { describe, expect, it } from 'vitest';

import {
  INTERNAL_ERROR_MESSAGE,
  SERVICE_UNAVAILABLE_MESSAGE,
  codeForStatus,
  createErrorEnvelope,
  messageForCode,
  messageForStatus,
} from './api-error.js';

describe('codeForStatus', () => {
  it('maps the documented generic codes', () => {
    expect(codeForStatus(400)).toBe('BAD_REQUEST');
    expect(codeForStatus(401)).toBe('AUTH_INVALID_TOKEN');
    expect(codeForStatus(403)).toBe('AUTH_FORBIDDEN');
    expect(codeForStatus(404)).toBe('RESOURCE_NOT_FOUND');
    expect(codeForStatus(409)).toBe('CONFLICT');
    expect(codeForStatus(422)).toBe('UNPROCESSABLE_ENTITY');
    expect(codeForStatus(429)).toBe('RATE_LIMITED');
    expect(codeForStatus(500)).toBe('INTERNAL_ERROR');
    expect(codeForStatus(503)).toBe('DEPENDENCY_UNAVAILABLE');
  });

  it('uses an internal marker where the documentation has no generic code', () => {
    expect(codeForStatus(418)).toBe('HTTP_418');
    expect(codeForStatus(402)).toBe('HTTP_402');
  });
});

describe('messageForStatus', () => {
  it('never exposes an internal message for a 5xx status', () => {
    expect(messageForStatus(500)).toBe(INTERNAL_ERROR_MESSAGE);
    expect(messageForStatus(502)).toBe(INTERNAL_ERROR_MESSAGE);
  });

  it('answers 503 with the canonical text (ODR-E07)', () => {
    expect(messageForStatus(503)).toBe(SERVICE_UNAVAILABLE_MESSAGE);
    expect(messageForStatus(503)).toBe('Service unavailable.');
  });

  it('answers a 4xx status with safe text', () => {
    expect(messageForStatus(404)).toBe('Resource not found.');
    expect(messageForStatus(409)).toBe('The request conflicts with the current state.');
    expect(messageForStatus(422)).toBe('The request cannot be processed.');
    expect(messageForStatus(400)).toBe('Bad request.');
  });

  it('uses a generic fallback for an undocumented 4xx status', () => {
    expect(messageForStatus(418)).toBe('The request failed.');
  });
});

describe('messageForCode', () => {
  it('uses the catalog text of a feature code', () => {
    expect(messageForCode('OFFER_DUPLICATE', 409)).toBe('This offer already exists.');
    expect(messageForCode('PROMOTION_PRICE_NOT_LOWER', 422)).toBe(
      'The promotion price must be lower than the offer price.',
    );
  });

  it('uses the status text when the code is not in the catalog', () => {
    expect(messageForCode('SOMETHING_CUSTOM', 409)).toBe(
      'The request conflicts with the current state.',
    );
  });

  it('ignores the code for a 5xx status', () => {
    expect(messageForCode('OFFER_DUPLICATE', 500)).toBe(INTERNAL_ERROR_MESSAGE);
    expect(messageForCode('DEPENDENCY_UNAVAILABLE', 503)).toBe('Service unavailable.');
    expect(messageForCode('WHATEVER', 503)).toBe('Service unavailable.');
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
        code: 'BAD_REQUEST',
        message: 'Request validation failed.',
        details: [{ field: 'price', issue: 'min' }],
        requestId: 'req_1',
        timestamp: '2026-12-03T10:15:30.000Z',
      },
    });
  });

  it('supplies the catalog message when none is given', () => {
    const envelope = createErrorEnvelope({ status: 409, requestId: 'req_1' });

    expect(envelope.error.code).toBe('CONFLICT');
    expect(envelope.error.message).toBe('The request conflicts with the current state.');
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
      requestId: 'req_1',
    });

    expect(envelope.error.code).toBe('OFFER_DUPLICATE');
    expect(envelope.error.message).toBe('This offer already exists.');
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
