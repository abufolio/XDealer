/**
 * Per-request context.
 *
 * The id lives on the request object, not in an async store: one middleware
 * sets it, and the filter, the interceptor and the logger read the same value.
 * The id therefore cannot change during a request.
 */

import type { IncomingHttpHeaders } from 'node:http';

import { REQUEST_ID_HEADER, generateRequestId, resolveRequestId } from './request-id.js';

export const REQUEST_ID_KEY = Symbol('xdealer.requestId');
export const REQUEST_STARTED_AT_KEY = Symbol('xdealer.requestStartedAt');

export interface RequestWithContext {
  readonly headers: IncomingHttpHeaders;
  method?: string;
  url?: string;
  originalUrl?: string;
  [REQUEST_ID_KEY]?: string;
  [REQUEST_STARTED_AT_KEY]?: number;
}

export interface ResponseWithHeaders {
  setHeader(name: string, value: string): unknown;
}

/** First middleware in the chain: assign the id, echo it, start the timer. */
export function requestIdMiddleware(
  request: RequestWithContext,
  response: ResponseWithHeaders,
  next: (error?: unknown) => void,
): void {
  const id = resolveRequestId(request.headers['x-request-id']);
  request[REQUEST_ID_KEY] = id;
  request[REQUEST_STARTED_AT_KEY] = Date.now();
  response.setHeader(REQUEST_ID_HEADER, id);
  next();
}

/** The id of this request. Creates and stores one if the middleware was skipped. */
export function getRequestId(request: object): string {
  const target = request as RequestWithContext;
  const current = target[REQUEST_ID_KEY];
  if (typeof current === 'string') {
    return current;
  }
  const created = generateRequestId();
  target[REQUEST_ID_KEY] = created;
  return created;
}

/** Milliseconds since the request started. */
export function getRequestLatencyMs(request: object): number {
  const startedAt = (request as RequestWithContext)[REQUEST_STARTED_AT_KEY];
  return typeof startedAt === 'number' ? Math.max(0, Date.now() - startedAt) : 0;
}

/** Path only. A query string may carry a secret, so it is never logged. */
export function getRequestRoute(request: RequestWithContext): string {
  const raw = request.originalUrl ?? request.url ?? '';
  const index = raw.indexOf('?');
  return index === -1 ? raw : raw.slice(0, index);
}
