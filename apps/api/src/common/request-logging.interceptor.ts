/**
 * One structured log line per successful request.
 *
 * Failures are logged by `AllExceptionsFilter`, so a failing request produces
 * one line, not two. Nothing from the body or the query string is logged.
 */

import { Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import type { Observable } from 'rxjs';

import {
  getRequestId,
  getRequestLatencyMs,
  getRequestRoute,
} from './request-context.js';
import type { RequestWithContext } from './request-context.js';
import type { AppLogger } from '../logging/logger.js';

interface ResponseLike {
  statusCode?: number;
  once(event: 'finish', listener: () => void): unknown;
}

@Injectable()
export class RequestLoggingInterceptor implements NestInterceptor {
  readonly #logger: AppLogger;

  constructor(logger: AppLogger) {
    this.#logger = logger;
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const http = context.switchToHttp();
    const request = http.getRequest<RequestWithContext>();
    const response = http.getResponse<ResponseLike>();
    const requestId = getRequestId(request);

    response.once('finish', () => {
      const status = typeof response.statusCode === 'number' ? response.statusCode : 0;
      if (status >= 400) {
        // The exception filter already logged this request.
        return;
      }
      this.#logger.log('Request completed', {
        requestId,
        method: request.method ?? 'UNKNOWN',
        route: getRequestRoute(request),
        status,
        latencyMs: getRequestLatencyMs(request),
      });
    });

    return next.handle();
  }
}
