/**
 * Global exception filter: every error leaves the API in one envelope.
 *
 * Contract: `docs/backend/ERROR_HANDLING.md` §1, §4, §6.
 *
 * - The HTTP status of a NestJS `HttpException` is kept.
 * - An unknown exception becomes 500 `INTERNAL_ERROR`.
 * - A 5xx response carries a generic message. The stack and the original
 *   message go to the server log only.
 * - The log line has `code`, `requestId`, method, route (no query) and latency.
 */

import { Catch, HttpException, HttpStatus } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter, HttpServer } from '@nestjs/common';


import {
  INTERNAL_ERROR_CODE,
  INTERNAL_ERROR_MESSAGE,
  codeForStatus,
  createErrorEnvelope,
  messageForStatus,
} from './api-error.js';
import type { ApiErrorDetail } from './api-error.js';
import { PassthroughHttpException } from './passthrough.exception.js';
import {
  getRequestId,
  getRequestLatencyMs,
  getRequestRoute,
} from './request-context.js';
import type { RequestWithContext } from './request-context.js';
import type { AppLogger } from '../logging/logger.js';

const MAX_DETAILS = 20;
const MAX_MESSAGE_LENGTH = 300;
const SAFE_CODE = /^[A-Z][A-Z0-9_]{2,63}$/;
const SAFE_FIELD = /^[A-Za-z0-9_[\]-][A-Za-z0-9_.\[\]-]{0,119}$/;
const SAFE_ISSUE = /^[A-Za-z0-9_-]{1,64}$/;

interface ErrorBodyFields {
  code?: string;
  message?: string;
  details?: ApiErrorDetail[];
}

/**
 * A client message must never echo a query string or a fragment. The framework
 * 404 text contains the raw request URL, so everything from `?` or `#` is cut.
 * A message that carries no query is returned unchanged.
 */
export function sanitizeClientMessage(message: string): string {
  const cut = message.search(/[?#]/);
  const safe = cut === -1 ? message : message.slice(0, cut);
  return safe.length > MAX_MESSAGE_LENGTH ? safe.slice(0, MAX_MESSAGE_LENGTH) : safe;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function readBody(exception: unknown): ErrorBodyFields {
  if (!(exception instanceof HttpException)) {
    return {};
  }
  const response = exception.getResponse();
  if (typeof response === 'string') {
    return { message: response };
  }
  const body = asRecord(response);
  if (body === undefined) {
    return {};
  }

  const fields: ErrorBodyFields = {};
  const code = body['code'];
  if (typeof code === 'string' && SAFE_CODE.test(code)) {
    fields.code = code;
  }
  const message = body['message'];
  if (typeof message === 'string') {
    fields.message = message;
  }
  const details = body['details'];
  if (Array.isArray(details)) {
    const safe: ApiErrorDetail[] = [];
    for (const entry of details.slice(0, MAX_DETAILS)) {
      const record = asRecord(entry);
      if (record === undefined) {
        continue;
      }
      const field = record['field'];
      const issue = record['issue'];
      if (
        typeof field === 'string' &&
        typeof issue === 'string' &&
        SAFE_FIELD.test(field) &&
        SAFE_ISSUE.test(issue)
      ) {
        safe.push({ field, issue });
      }
    }
    if (safe.length > 0) {
      fields.details = safe;
    }
  }
  return fields;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  readonly #adapter: HttpServer;
  readonly #logger: AppLogger;

  constructor(adapter: HttpServer, logger: AppLogger) {
    this.#adapter = adapter;
    this.#logger = logger;
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<RequestWithContext>();
    const response = context.getResponse();
    const requestId = getRequestId(request);
    const route = getRequestRoute(request);
    const method = request.method ?? 'UNKNOWN';

    // Fixed machine bodies (readiness probe) pass through unchanged. The body
    // is not an envelope, so the filter logs the request here; the interceptor
    // skips any status >= 400, so this is the only line for the request.
    if (exception instanceof PassthroughHttpException) {
      const passthroughStatus = exception.getStatus();
      this.#logger.warn('Request answered with a fixed body', {
        requestId,
        method,
        route,
        status: passthroughStatus,
        latencyMs: getRequestLatencyMs(request),
      });
      this.#adapter.reply(response, exception.getResponse(), passthroughStatus);
      return;
    }

    const rawStatus = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const status = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599
      ? rawStatus
      : HttpStatus.INTERNAL_SERVER_ERROR;
    const isServerError = status >= 500;
    const body = readBody(exception);

    const code = isServerError
      ? (exception instanceof HttpException ? body.code ?? INTERNAL_ERROR_CODE : INTERNAL_ERROR_CODE)
      : body.code ?? codeForStatus(status);
    const message = isServerError
      ? INTERNAL_ERROR_MESSAGE
      : sanitizeClientMessage(body.message ?? messageForStatus(status));

    const envelope = createErrorEnvelope({
      status,
      code,
      message,
      requestId,
      ...(body.details === undefined ? {} : { details: body.details }),
    });

    const fields = {
      requestId,
      method,
      route,
      status,
      code,
      latencyMs: getRequestLatencyMs(request),
    };

    if (isServerError) {
      this.#logger.error('Request failed', fields, toError(exception));
    } else {
      this.#logger.warn('Request rejected', fields);
    }

    this.#adapter.reply(response, envelope, status);
  }
}

function toError(exception: unknown): Error {
  if (exception instanceof Error) {
    return exception;
  }
  return new Error('Non-error exception thrown');
}
