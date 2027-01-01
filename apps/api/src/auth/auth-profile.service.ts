import {
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { CLOCK, type Clock } from '../common/clock.js';
import { canonicalUuid } from '../common/uuid.js';
import { AuthorizationResolutionService } from '../companies/authorization-resolution.service.js';

/**
 * Allowlisted platform capabilities exposed by `GET /api/v1/auth/me`.
 *
 * The Admin Panel MVP currently uses only these two platform capabilities
 * (ODR-ADMIN-10). Other effective platform permissions (for example
 * `role:manage` or `settings:manage`) are not frontend capabilities for the
 * current MVP and stay out of this response until a separate contract needs
 * them. Order is fixed and deterministic.
 */
export const AUTH_ME_PLATFORM_PERMISSIONS = [
  'dealer:read',
  'dealer:moderate',
] as const;

const AUTH_ME_PERMISSION_SET = new Set<string>(AUTH_ME_PLATFORM_PERMISSIONS);

export interface AuthMeProfile {
  readonly id: string;
  readonly permissions: string[];
}

/**
 * Build the authenticated user's minimal self-profile.
 *
 * Effective permissions are resolved fresh from persisted state with the same
 * read-only resolver used by PersistedAuthorizationProvider (platform scope,
 * companyId = null). Company memberships, company roles and company-scoped
 * grants cannot contribute. Expired/revoked grants and inactive users are
 * already excluded by the resolver. No roles or memberships are exposed.
 */
@Injectable()
export class AuthProfileService {
  constructor(
    @Inject(AuthorizationResolutionService)
    private readonly resolution: AuthorizationResolutionService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async getCurrentProfile(actorUserId: string): Promise<AuthMeProfile> {
    const actor = canonicalUuid(actorUserId);
    if (actor === null) {
      throw new UnauthorizedException({ code: 'AUTH_INVALID_TOKEN' });
    }

    const now = this.clock();
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
      throw new ForbiddenException();
    }

    let codes: readonly string[] | null;
    try {
      codes = await this.resolution.resolvePermissionCodes(actor, null, now);
    } catch {
      throw new ForbiddenException();
    }
    if (!Array.isArray(codes)) {
      throw new ForbiddenException();
    }

    const effective = new Set<string>();
    for (const code of codes) {
      if (typeof code === 'string' && AUTH_ME_PERMISSION_SET.has(code)) {
        effective.add(code);
      }
    }
    return {
      id: actor,
      permissions: AUTH_ME_PLATFORM_PERMISSIONS.filter((code) => effective.has(code)),
    };
  }
}
