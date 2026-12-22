import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * HTTP 429 exception that carries the required Retry-After value in seconds.
 *
 * The value is a response header only (ODR-R07); the error envelope keeps the
 * standard `RATE_LIMITED` code and does not echo the wait time in the body.
 */
export class RateLimitedException extends HttpException {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    const safeSeconds =
      typeof retryAfterSeconds === 'number' && Number.isFinite(retryAfterSeconds)
        ? Math.max(1, Math.ceil(retryAfterSeconds))
        : 1;
    super({ code: 'RATE_LIMITED' }, HttpStatus.TOO_MANY_REQUESTS);
    this.retryAfterSeconds = safeSeconds;
  }
}
