import { randomUUID } from 'node:crypto';

import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { AuditActorType } from '../generated/prisma/enums.js';
import { Prisma } from '../generated/prisma/client.js';
import type { UserPermission, UserRole } from '../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuditRecordInput } from '../audit/audit.types.js';
import {
  PROVISIONAL_ADMIN_AUDIT_ACTIONS,
  type UserPermissionAuditSnapshot,
  type UserRoleAuditSnapshot,
} from './admin.audit.js';
import { AdminRepository } from './admin.repository.js';
import type {
  AdminTransaction,
  GrantPermissionInput,
  GrantPlatformRoleInput,
  RevokePlatformRoleInput,
} from './admin.types.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REASON_MAX_LENGTH = 255;
/**
 * Company-scoped grants can never hold these platform-reserved permissions
 * (AUTHORIZATION.md §4, DATABASE_RULES.md §7).
 */
const PLATFORM_RESERVED_PERMISSIONS = new Set([
  'settings:manage',
  'role:manage',
  'user:manage',
  'plan:manage',
  'analytics:platform',
  'audit:read',
]);

function toSnapshotRole(role: UserRole): UserRoleAuditSnapshot {
  return {
    id: role.id,
    userId: role.userId,
    roleId: role.roleId,
    grantedBy: role.grantedBy,
    revokedAt: role.revokedAt,
    revokedBy: role.revokedBy,
    createdAt: role.createdAt,
  };
}

function toSnapshotPermission(grant: UserPermission): UserPermissionAuditSnapshot {
  return {
    id: grant.id,
    userId: grant.userId,
    permissionId: grant.permissionId,
    companyId: grant.companyId,
    grantedBy: grant.grantedBy,
    reason: grant.reason,
    expiresAt: grant.expiresAt,
    revokedAt: grant.revokedAt,
    revokedBy: grant.revokedBy,
    createdAt: grant.createdAt,
  };
}

function assertUuid(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new UnprocessableEntityException();
  }
}

function normalizeUuid(value: string): string {
  return value.toLowerCase();
}

function assertOptionalUuid(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  assertUuid(value);
  return value;
}

function validateReason(reason: unknown): string {
  if (typeof reason !== 'string') {
    throw new UnprocessableEntityException();
  }
  const normalized = reason.trim();
  if (normalized.length === 0 || [...normalized].length > REASON_MAX_LENGTH) {
    throw new UnprocessableEntityException();
  }
  return normalized;
}

function validateExpiresAt(expiresAt: unknown, now: Date): Date {
  if (!(expiresAt instanceof Date) || Number.isNaN(expiresAt.getTime())) {
    throw new UnprocessableEntityException();
  }
  if (expiresAt.getTime() <= now.getTime()) {
    throw new UnprocessableEntityException();
  }
  return expiresAt;
}

function violatedUniqueIndex(error: unknown): string | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
    return null;
  }
  const meta: unknown = error.meta;
  if (typeof meta !== 'object' || meta === null) {
    return null;
  }
  const record = meta as Record<string, unknown>;
  for (const field of ['constraint', 'constraintName', 'index', 'target'] as const) {
    const value = record[field];
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }
  // Prisma may expose a column list in `meta.target`. A column list does not
  // prove which partial unique index failed, so the name is treated as unknown
  // and no retry is attempted.
  return null;
}

function isExpectedUniqueViolation(error: unknown, expected: readonly string[]): boolean {
  const index = violatedUniqueIndex(error);
  return index !== null && expected.includes(index);
}

function mapPersistenceError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002' || error.code === 'P2003') {
      throw new ConflictException();
    }
    if (error.code === 'P2025') {
      throw new NotFoundException();
    }
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    throw new ServiceUnavailableException();
  }
  throw error;
}

/**
 * Internal grant lifecycle service.
 *
 * Authorization boundary: no HTTP controller is exposed. The future auth and
 * permission guard layer must authorize callers (including the Super Admin
 * rule for individual permission grants, Q-Identity-07) before calling this
 * service. This service enforces the approved data rules that do not depend on
 * that missing layer: platform role scope, self-grant denial, mandatory reason
 * and expiry, reserved-permission denial for company scope, active membership
 * check, and historical revocation.
 *
 * Audit event names and payload snapshots are provisional.
 */
@Injectable()
export class AdminService {
  constructor(
    @Inject(AdminRepository) private readonly repository: AdminRepository,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async grantPlatformRole(
    actorId: string,
    input: GrantPlatformRoleInput,
  ): Promise<UserRole> {
    assertUuid(actorId);
    assertGrantPlatformRoleInput(input);

    return this.runWithNamedIndexRetry(['user_roles_active_unique'], () =>
      this.repository.transaction(async (tx) => {
        const role = await this.repository.findRoleById(tx, input.roleId);
        if (role === null || role.scope !== 'platform') {
          throw new UnprocessableEntityException();
        }

        const existing = await this.repository.lockActivePlatformRole(
          tx,
          input.userId,
          input.roleId,
        );
        if (existing !== null) {
          return existing;
        }

        const created = await this.repository.createUserRole(tx, {
          id: randomUUID(),
          userId: input.userId,
          roleId: input.roleId,
          grantedBy: actorId,
          revokedAt: null,
          revokedBy: null,
        });
        await this.recordAudit(tx, actorId, {
          action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.platformRoleGranted,
          entityType: 'UserRole',
          entityId: created.id,
          after: toSnapshotRole(created),
        });
        return created;
      }),
    );
  }

  async revokePlatformRole(
    actorId: string,
    input: RevokePlatformRoleInput,
  ): Promise<UserRole | null> {
    assertUuid(actorId);
    assertGrantPlatformRoleInput(input);

    return this.runMappedTransaction(async (tx) => {
      const active = await this.repository.lockActivePlatformRole(
        tx,
        input.userId,
        input.roleId,
      );
      if (active === null) {
        return null;
      }

      const revoked = await this.repository.updateUserRole(tx, active.id, {
        revokedAt: new Date(),
        revokedBy: actorId,
      });
      await this.recordAudit(tx, actorId, {
        action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.platformRoleRevoked,
        entityType: 'UserRole',
        entityId: revoked.id,
        before: toSnapshotRole(active),
        after: toSnapshotRole(revoked),
      });
      return revoked;
    });
  }

  async grantPermission(
    actorId: string,
    input: GrantPermissionInput,
  ): Promise<UserPermission> {
    assertUuid(actorId);
    assertGrantPermissionInput(actorId, input);

    const now = new Date();
    const companyId = input.companyId ?? null;
    const reason = validateReason(input.reason);
    const expiresAt = validateExpiresAt(input.expiresAt, now);

    const expectedIndex =
      companyId === null
        ? 'user_permissions_global_unique'
        : 'user_permissions_company_unique';

    return this.runWithNamedIndexRetry([expectedIndex], () =>
      this.repository.transaction(async (tx) => {
        const permission = await this.repository.findPermissionById(tx, input.permissionId);
        if (permission === null) {
          throw new UnprocessableEntityException();
        }
        if (companyId !== null && PLATFORM_RESERVED_PERMISSIONS.has(permission.code)) {
          throw new UnprocessableEntityException();
        }

        if (companyId !== null) {
          const membership = await this.repository.lockMembership(
            tx,
            companyId,
            input.userId,
            'share',
          );
          if (membership === null || membership.status !== 'active') {
            throw new UnprocessableEntityException();
          }
        }

        const existing = await this.repository.lockActiveUserPermissionForTuple(
          tx,
          input.userId,
          input.permissionId,
          companyId,
        );

        if (existing !== null) {
          if (existing.expiresAt.getTime() > now.getTime()) {
            return existing;
          }
          await this.revokeExpiredPermission(tx, actorId, existing, now);
        }

        const created = await this.repository.createUserPermission(tx, {
          id: randomUUID(),
          userId: input.userId,
          permissionId: input.permissionId,
          companyId,
          grantedBy: actorId,
          reason,
          expiresAt,
          revokedAt: null,
          revokedBy: null,
        });
        await this.recordAudit(tx, actorId, {
          action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.permissionGranted,
          entityType: 'UserPermission',
          entityId: created.id,
          companyId,
          after: toSnapshotPermission(created),
        });
        return created;
      }),
    );
  }

  async revokePermission(actorId: string, grantId: string): Promise<UserPermission | null> {
    assertUuid(actorId);
    assertUuid(grantId);

    return this.runMappedTransaction(async (tx) => {
      const current = await this.repository.findUserPermissionById(tx, grantId);
      if (current === null) {
        throw new NotFoundException();
      }
      if (current.revokedAt !== null) {
        return null;
      }

      if (current.companyId !== null) {
        await this.repository.lockMembership(tx, current.companyId, current.userId, 'share');
      }

      const active = await this.repository.lockActiveUserPermissionById(tx, grantId);
      if (active === null) {
        return null;
      }

      const revoked = await this.repository.updateUserPermission(tx, active.id, {
        revokedAt: new Date(),
        revokedBy: actorId,
      });
      await this.recordAudit(tx, actorId, {
        action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.permissionRevoked,
        entityType: 'UserPermission',
        entityId: revoked.id,
        companyId: revoked.companyId,
        before: toSnapshotPermission(active),
        after: toSnapshotPermission(revoked),
      });
      return revoked;
    });
  }

  /**
   * Revoke all active grants for one user and company in the caller's
   * transaction.
   *
   * Requirements: caller owns `tx`; no nested transaction, commit or rollback;
   * lock membership before grants; lock grants FOR UPDATE in ascending id
   * order; audit every revocation in `tx`; return the count; propagate failures.
   */
  async revokeCompanyScopedGrants(
    userId: string,
    companyId: string,
    actorId: string,
    tx: AdminTransaction,
  ): Promise<number> {
    assertUuid(userId);
    assertUuid(companyId);
    assertUuid(actorId);
    if (typeof tx !== 'object' || tx === null) {
      throw new UnprocessableEntityException();
    }

    await this.repository.lockMembership(tx, companyId, userId, 'share');
    const activeGrants = await this.repository.lockActiveCompanyScopedGrants(
      tx,
      userId,
      companyId,
    );

    const now = new Date();
    let revokedCount = 0;
    for (const grant of activeGrants) {
      const revoked = await this.repository.updateUserPermission(tx, grant.id, {
        revokedAt: now,
        revokedBy: actorId,
      });
      await this.recordAudit(tx, actorId, {
        action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.permissionRevoked,
        entityType: 'UserPermission',
        entityId: revoked.id,
        companyId,
        before: toSnapshotPermission(grant),
        after: toSnapshotPermission(revoked),
      });
      revokedCount += 1;
    }
    return revokedCount;
  }

  private async revokeExpiredPermission(
    tx: Prisma.TransactionClient,
    actorId: string,
    expired: UserPermission,
    now: Date,
  ): Promise<void> {
    const revoked = await this.repository.updateUserPermission(tx, expired.id, {
      revokedAt: now,
      revokedBy: actorId,
    });
    await this.recordAudit(tx, actorId, {
      action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.permissionRevoked,
      entityType: 'UserPermission',
      entityId: revoked.id,
      companyId: revoked.companyId,
      before: toSnapshotPermission(expired),
      after: toSnapshotPermission(revoked),
    });
  }

  private async runMappedTransaction<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.repository.transaction(operation);
    } catch (error) {
      mapPersistenceError(error);
    }
  }

  private async runWithNamedIndexRetry<T>(
    expectedIndexes: readonly string[],
    operation: () => Promise<T>,
  ): Promise<T> {
    let retried = false;
    for (;;) {
      try {
        return await operation();
      } catch (error) {
        if (isExpectedUniqueViolation(error, expectedIndexes)) {
          if (!retried) {
            retried = true;
            // The failed repository.transaction has rolled back. The next
            // loop iteration opens a fresh transaction and re-reads state.
            continue;
          }
          throw new ConflictException();
        }
        mapPersistenceError(error);
      }
    }
  }

  private async recordAudit(
    tx: Prisma.TransactionClient,
    actorId: string,
    input: Pick<
      AuditRecordInput,
      'action' | 'entityType' | 'entityId' | 'companyId' | 'before' | 'after'
    >,
  ): Promise<void> {
    await this.audit.record(tx, {
      ...input,
      actorUserId: actorId,
      actorType: AuditActorType.user,
    });
  }
}

function assertGrantPlatformRoleInput(
  input: GrantPlatformRoleInput | RevokePlatformRoleInput,
): void {
  if (input === null || typeof input !== 'object') {
    throw new UnprocessableEntityException();
  }
  assertUuid(input.userId);
  assertUuid(input.roleId);
}

function assertGrantPermissionInput(actorId: string, input: GrantPermissionInput): void {
  if (input === null || typeof input !== 'object') {
    throw new UnprocessableEntityException();
  }
  assertUuid(input.userId);
  assertUuid(input.permissionId);
  assertOptionalUuid(input.companyId);
  if (normalizeUuid(actorId) === normalizeUuid(input.userId)) {
    throw new UnprocessableEntityException();
  }
}

