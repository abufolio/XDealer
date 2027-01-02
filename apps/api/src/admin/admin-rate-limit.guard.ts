import { Inject, Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';

import { requireAuthContext } from '../common/auth-context.js';
import { ADMIN_RATE_LIMITER, type AdminRateLimiter } from './admin-rate-limiter.js';

/**
 * Controller-level ODR-ADMIN-08 guard.
 *
 * Global AuthGuard and PermissionsGuard run first, so the trusted principal is
 * already attached and unauthorized calls are rejected before the budget is
 * consumed. The guard reads only the server-authenticated user id through
 * `requireAuthContext`, which fails closed on missing or forged identity. Both
 * admin controllers share the same injected limiter, so one user has one
 * shared 300 requests/minute budget across all administrative routes.
 */
@Injectable()
export class AdminRateLimitGuard implements CanActivate {
  constructor(
    @Inject(ADMIN_RATE_LIMITER) private readonly limiter: AdminRateLimiter,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') {
      return false;
    }
    const request: unknown = context.switchToHttp().getRequest();
    const principal = requireAuthContext(request);
    this.limiter.consume(principal.userId);
    return true;
  }
}
