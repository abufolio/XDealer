import {
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { requireAuthContext } from '../common/auth-context.js';
import {
  AUTHORIZATION_PROVIDER,
  requireAuthorization,
  type AuthorizationProvider,
} from '../common/authorization.js';
import {
  AUTHENTICATED_ONLY_KEY,
  REQUIRE_PERMISSION_KEY,
  type RoutePermissionOptions,
} from '../common/permissions.decorator.js';
import { canonicalUuid } from '../common/uuid.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';

const PERMISSION_PATTERN = /^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$/;
const PERMISSION_MAX_LENGTH = 80;
const PARAM_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;
const PARAM_NAME_MAX_LENGTH = 64;

interface PermissionRequirement {
  readonly permission: string;
  readonly scope: RoutePermissionOptions['scope'];
  readonly companyParam?: string;
}

function deny(): never {
  throw new ForbiddenException();
}

function ownDataProperty(target: object, key: PropertyKey): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  if (descriptor === undefined || !Object.hasOwn(descriptor, 'value')) {
    throw new Error('Missing own data property.');
  }
  return descriptor.value;
}

function hasExactKeys(record: object, allowed: readonly string[]): boolean {
  const keys = Reflect.ownKeys(record);
  if (keys.length !== allowed.length) {
    return false;
  }
  return keys.every(
    (key) => typeof key === 'string' && allowed.includes(key),
  );
}

/**
 * Validate the metadata created by `@RequirePermission`.
 *
 * Only own data properties with the exact documented shape are accepted.
 * Inherited fields, accessors, extra keys, unknown scopes and malformed
 * permission codes deny the request without invoking any getter.
 */
function parsePermissionRequirement(raw: unknown): PermissionRequirement {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    deny();
  }
  const permission = ownDataProperty(raw, 'permission');
  if (
    typeof permission !== 'string' ||
    permission.length === 0 ||
    permission.length > PERMISSION_MAX_LENGTH ||
    !PERMISSION_PATTERN.test(permission)
  ) {
    deny();
  }
  const scope = ownDataProperty(raw, 'scope');
  if (scope === 'platform') {
    if (!hasExactKeys(raw, ['permission', 'scope'])) {
      deny();
    }
    return { permission, scope };
  }
  if (scope === 'company') {
    if (!hasExactKeys(raw, ['permission', 'scope', 'companyParam'])) {
      deny();
    }
    const companyParam = ownDataProperty(raw, 'companyParam');
    if (
      typeof companyParam !== 'string' ||
      companyParam.length === 0 ||
      companyParam.length > PARAM_NAME_MAX_LENGTH ||
      !PARAM_NAME_PATTERN.test(companyParam)
    ) {
      deny();
    }
    return { permission, scope, companyParam };
  }
  deny();
}

/**
 * Resolve company scope only from a validated server-side route parameter.
 *
 * `X-Company-Id`, query fields and body fields are never consulted here. The
 * provider still verifies active membership and permission for the canonical
 * company id. A missing or malformed route parameter denies the request.
 */
function resolveCompanyScope(request: unknown, companyParam: string): string {
  if (typeof request !== 'object' || request === null) {
    deny();
  }
  const params = Reflect.get(request, 'params');
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    deny();
  }
  const rawCompanyId = ownDataProperty(params, companyParam);
  const companyId = canonicalUuid(rawCompanyId);
  if (companyId === null) {
    deny();
  }
  return companyId;
}

/**
 * Route-level permission enforcement.
 *
 * Evaluation order:
 * 1. `@Public()` routes return true only when no authorization marker is
 *    attached; conflicting metadata denies.
 * 2. A trusted principal must already be attached by AuthGuard; otherwise the
 *    request fails with 401 `AUTH_INVALID_TOKEN`.
 * 3. Route metadata must be exactly one of `@RequirePermission(...)` or
 *    `@AuthenticatedOnly()`. Missing, malformed or conflicting metadata is
 *    denied with 403 `AUTH_FORBIDDEN`.
 * 4. Permission routes call the single AUTHORIZATION_PROVIDER through the
 *    existing fail-closed `requireAuthorization` gate. Missing provider,
 *    provider errors, malformed decisions and denials all return 403.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Optional()
    @Inject(AUTHORIZATION_PROVIDER)
    private readonly authorization?: AuthorizationProvider,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    try {
      if (context.getType() !== 'http') {
        deny();
      }

      const targets = [context.getHandler(), context.getClass()];
      const isPublic = this.reflector.getAllAndOverride<unknown>(IS_PUBLIC_KEY, targets);
      const rawPermission = this.reflector.getAllAndOverride<unknown>(
        REQUIRE_PERMISSION_KEY,
        targets,
      );
      const rawAuthenticatedOnly = this.reflector.getAllAndOverride<unknown>(
        AUTHENTICATED_ONLY_KEY,
        targets,
      );

      if (isPublic === true) {
        if (rawPermission !== undefined || rawAuthenticatedOnly !== undefined) {
          deny();
        }
        return true;
      }

      const request: unknown = context.switchToHttp().getRequest();
      const principal = requireAuthContext(request);

      if (rawPermission !== undefined && rawAuthenticatedOnly !== undefined) {
        deny();
      }

      if (rawPermission !== undefined) {
        const requirement = parsePermissionRequirement(rawPermission);
        const companyId =
          requirement.scope === 'company'
            ? resolveCompanyScope(request, requirement.companyParam ?? '')
            : null;
        await requireAuthorization(this.authorization, {
          actorUserId: principal.userId,
          permission: requirement.permission,
          companyId,
        });
        return true;
      }

      if (rawAuthenticatedOnly !== undefined) {
        if (rawAuthenticatedOnly !== true) {
          deny();
        }
        return true;
      }

      deny();
    } catch (error) {
      if (error instanceof UnauthorizedException || error instanceof ForbiddenException) {
        throw error;
      }
      throw new ForbiddenException();
    }
  }
}
