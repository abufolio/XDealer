import { Inject, Injectable } from '@nestjs/common';
import { PLATFORM_ONLY_PERMISSION_CODES } from '@xdealer/shared';

import { canonicalUuid } from '../common/uuid.js';
import { PrismaService } from '../prisma/prisma.service.js';

const PLATFORM_ONLY_PERMISSIONS = new Set<string>(PLATFORM_ONLY_PERMISSION_CODES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function collectRolePermissionCodes(role: unknown): Set<string> | null {
  if (!isRecord(role)) {
    return null;
  }
  const permissions = role['rolePermissions'];
  if (!Array.isArray(permissions)) {
    return null;
  }
  const codes = new Set<string>();
  for (const entry of permissions) {
    if (!isRecord(entry)) {
      return null;
    }
    const permission = entry['permission'];
    if (!isRecord(permission)) {
      return null;
    }
    const code = permission['code'];
    if (typeof code !== 'string' || code.length === 0) {
      return null;
    }
    codes.add(code);
  }
  return codes;
}

function addActiveGrantCodes(
  target: Set<string>,
  grants: readonly unknown[],
  companyId: string | null,
  now: Date,
): boolean {
  for (const grant of grants) {
    if (!isRecord(grant)) {
      return false;
    }
    if (grant['revokedAt'] !== null) {
      return false;
    }
    const grantCompanyId = grant['companyId'];
    if (companyId === null) {
      if (grantCompanyId !== null) {
        return false;
      }
    } else if (grantCompanyId !== null && grantCompanyId !== companyId) {
      // A foreign company-scoped row must never leak into this resolution.
      return false;
    }
    const expiresAt = grant['expiresAt'];
    if (
      !(expiresAt instanceof Date) ||
      !Number.isFinite(expiresAt.getTime())
    ) {
      return false;
    }
    const permission = grant['permission'];
    if (!isRecord(permission)) {
      return false;
    }
    const code = permission['code'];
    if (typeof code !== 'string' || code.length === 0) {
      return false;
    }
    if (expiresAt.getTime() > now.getTime()) {
      target.add(code);
    }
  }
  return true;
}

/**
 * Read-only grant/role resolution (AUTHORIZATION.md §4).
 *
 * Owner decision Q-Identity-06 keeps grant writes in AdminModule and
 * company_members writes in CompanyMembersModule. This service in
 * CompaniesModule only reads persisted identity, membership, role permission
 * and individual grant rows; it never writes them and performs no audit write.
 *
 * Returns null on malformed persisted data or provider failure (fail closed),
 * and an empty array when the identity has no effective permissions. Company
 * scope requires an active membership before any grant is considered; a
 * missing/inactive membership never falls back to global grants. Expiry uses
 * the injected clock passed by the provider.
 */
@Injectable()
export class AuthorizationResolutionService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async resolvePermissionCodes(
    actorUserId: string,
    companyId: string | null,
    now: Date,
  ): Promise<readonly string[] | null> {
    const actor = canonicalUuid(actorUserId);
    if (
      actor === null ||
      !(now instanceof Date) ||
      !Number.isFinite(now.getTime())
    ) {
      return null;
    }

    let canonicalCompanyId: string | null = null;
    if (companyId !== null) {
      const canonical = canonicalUuid(companyId);
      if (canonical === null) {
        return null;
      }
      canonicalCompanyId = canonical;
    }

    const user = await this.prisma.user.findFirst({
      where: { id: actor, status: 'active', deletedAt: null },
      select: { id: true, status: true, deletedAt: true },
    });
    if (
      user === null ||
      canonicalUuid(user.id) !== actor ||
      user.status !== 'active' ||
      user.deletedAt !== null
    ) {
      return null;
    }

    if (canonicalCompanyId !== null) {
      return this.resolveCompanyPermissions(actor, canonicalCompanyId, now);
    }
    return this.resolvePlatformPermissions(actor, now);
  }

  private async resolveCompanyPermissions(
    actorUserId: string,
    companyId: string,
    now: Date,
  ): Promise<readonly string[] | null> {
    const membership = await this.prisma.companyMember.findFirst({
      where: { companyId, userId: actorUserId, status: 'active' },
      select: {
        id: true,
        companyId: true,
        userId: true,
        status: true,
        role: {
          select: {
            scope: true,
            rolePermissions: {
              select: { permission: { select: { code: true } } },
            },
          },
        },
      },
    });

    if (membership === null) {
      // Company scope requires active membership; do not fall back to global
      // grants for a user who is not an active member of this company.
      return [];
    }
    if (
      membership.companyId !== companyId ||
      membership.userId !== actorUserId ||
      membership.status !== 'active'
    ) {
      return null;
    }

    const role: unknown = membership.role;
    if (!isRecord(role) || role['scope'] !== 'company') {
      return null;
    }
    const codes = collectRolePermissionCodes(role);
    if (codes === null) {
      return null;
    }

    const grants = await this.prisma.userPermission.findMany({
      where: {
        userId: actorUserId,
        revokedAt: null,
        OR: [{ companyId }, { companyId: null }],
      },
      select: {
        companyId: true,
        expiresAt: true,
        revokedAt: true,
        permission: { select: { code: true } },
      },
    });
    if (!addActiveGrantCodes(codes, grants, companyId, now)) {
      return null;
    }
    // Platform-only permissions must never be granted by company scope, even
    // if a legacy or malformed company role or grant still carries them.
    return [...codes].filter((code) => !PLATFORM_ONLY_PERMISSIONS.has(code));
  }

  private async resolvePlatformPermissions(
    actorUserId: string,
    now: Date,
  ): Promise<readonly string[] | null> {
    const assignments = await this.prisma.userRole.findMany({
      where: {
        userId: actorUserId,
        revokedAt: null,
        role: { scope: 'platform' },
      },
      select: {
        userId: true,
        revokedAt: true,
        role: {
          select: {
            scope: true,
            rolePermissions: {
              select: { permission: { select: { code: true } } },
            },
          },
        },
      },
    });

    const codes = new Set<string>();
    for (const assignment of assignments) {
      if (!isRecord(assignment)) {
        return null;
      }
      if (
        assignment['userId'] !== actorUserId ||
        assignment['revokedAt'] !== null
      ) {
        return null;
      }
      const role = assignment['role'];
      if (!isRecord(role) || role['scope'] !== 'platform') {
        return null;
      }
      const roleCodes = collectRolePermissionCodes(role);
      if (roleCodes === null) {
        return null;
      }
      for (const code of roleCodes) {
        codes.add(code);
      }
    }

    const grants = await this.prisma.userPermission.findMany({
      where: { userId: actorUserId, companyId: null, revokedAt: null },
      select: {
        companyId: true,
        expiresAt: true,
        revokedAt: true,
        permission: { select: { code: true } },
      },
    });
    if (!addActiveGrantCodes(codes, grants, null, now)) {
      return null;
    }
    return [...codes];
  }
}
