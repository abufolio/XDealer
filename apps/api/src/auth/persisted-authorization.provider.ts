import { Inject, Injectable } from '@nestjs/common';

import { AuthorizationResolutionService } from '../companies/authorization-resolution.service.js';
import type {
  AuthorizationDecision,
  AuthorizationProvider,
  AuthorizationRequest,
} from '../common/authorization.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { canonicalUuid } from '../common/uuid.js';

const PERMISSION_PATTERN = /^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$/;
const PERMISSION_MAX_LENGTH = 80;

function deny(): AuthorizationDecision {
  return { allowed: false };
}

function ownDataProperty(target: object, key: PropertyKey): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  if (descriptor === undefined || !Object.hasOwn(descriptor, 'value')) {
    throw new Error('Missing own data property.');
  }
  return descriptor.value;
}

function isValidPermission(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= PERMISSION_MAX_LENGTH &&
    PERMISSION_PATTERN.test(value)
  );
}

/**
 * Production AuthorizationProvider backed by persisted identity, company
 * membership, role permission and individual grant data.
 *
 * Resolution rules (AUTHORIZATION.md §4):
 * - Platform scope (companyId === null): active platform role permissions plus
 *   active, unexpired global individual grants. Company roles, memberships and
 *   company-scoped grants never contribute.
 * - Company scope: requires an active membership in that company with a
 *   company-scoped role; adds that role's permissions plus active, unexpired
 *   grants for that company or global grants. Other companies' grants and
 *   platform roles never contribute.
 * - Absent permission, inactive membership, revoked/expired grant, inactive
 *   user, malformed data and provider errors all deny.
 */
@Injectable()
export class PersistedAuthorizationProvider implements AuthorizationProvider {
  constructor(
    @Inject(AuthorizationResolutionService)
    private readonly resolution: AuthorizationResolutionService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async authorize(request: AuthorizationRequest): Promise<AuthorizationDecision> {
    try {
      if (typeof request !== 'object' || request === null) {
        return deny();
      }

      const actorUserId = canonicalUuid(ownDataProperty(request, 'actorUserId'));
      if (actorUserId === null) {
        return deny();
      }

      const permission = ownDataProperty(request, 'permission');
      if (!isValidPermission(permission)) {
        return deny();
      }

      const rawCompanyId = ownDataProperty(request, 'companyId');
      let companyId: string | null;
      if (rawCompanyId === null) {
        companyId = null;
      } else {
        const canonicalCompanyId = canonicalUuid(rawCompanyId);
        if (canonicalCompanyId === null) {
          return deny();
        }
        companyId = canonicalCompanyId;
      }

      const now = this.clock();
      if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
        return deny();
      }

      const codes = await this.resolution.resolvePermissionCodes(
        actorUserId,
        companyId,
        now,
      );
      if (!Array.isArray(codes)) {
        return deny();
      }
      for (const code of codes) {
        if (!isValidPermission(code)) {
          return deny();
        }
      }

      return codes.includes(permission) ? { allowed: true } : deny();
    } catch {
      return deny();
    }
  }
}
