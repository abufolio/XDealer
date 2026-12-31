import { randomUUID } from 'node:crypto';

import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { PLATFORM_ONLY_PERMISSION_CODES } from '@xdealer/shared';

import { AuditActorType, CompanyStatus, CompanyType } from '../generated/prisma/enums.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Company, UserPermission, UserRole } from '../generated/prisma/client.js';
import {
  AUTHORIZATION_PROVIDER,
  requireAuthorization,
  type AuthorizationProvider,
} from '../common/authorization.js';
import { canonicalUuid } from '../common/uuid.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuditRecordInput } from '../audit/audit.types.js';
import {
  PROVISIONAL_ADMIN_AUDIT_ACTIONS,
  type UserPermissionAuditSnapshot,
  type UserRoleAuditSnapshot,
} from './admin.audit.js';
import { AdminRepository } from './admin.repository.js';
import type {
  GrantPermissionInput,
  GrantPlatformRoleInput,
  RevokePlatformRoleInput,
} from './admin.types.js';

const REASON_MAX_LENGTH = 255;
/**
 * Permission requested from the authorization provider for the privileged grant
 * lifecycle. `role:manage` is the documented platform-reserved permission for
 * managing roles and permissions (AUTHORIZATION.md §4,
 * USER_ROLES_AND_PERMISSIONS.md §2). Who holds it, including the Q-Identity-07
 * rule for individual permission grants, is decided by the provider and is
 * still open.
 */
const GRANT_MANAGEMENT_PERMISSION = 'role:manage';
/**
 * Company-scoped grants can never hold these platform-reserved permissions
 * (AUTHORIZATION.md §4, DATABASE_RULES.md §7). The canonical list also keeps
 * `dealer:read` and `dealer:moderate` platform-only (ODR-ADMIN-01).
 */
const PLATFORM_RESERVED_PERMISSIONS = new Set<string>(PLATFORM_ONLY_PERMISSION_CODES);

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

function requireUuid(value: unknown): string {
  const canonical = canonicalUuid(value);
  if (canonical === null) {
    throw new UnprocessableEntityException();
  }
  return canonical;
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

function validateExpiresAt(expiresAt: unknown): Date {
  if (!(expiresAt instanceof Date) || Number.isNaN(expiresAt.getTime())) {
    throw new UnprocessableEntityException();
  }
  return expiresAt;
}

function explicitUniqueIndexName(meta: Record<string, unknown>): string | null {
  for (const field of ['constraint', 'constraintName', 'index'] as const) {
    const value = meta[field];
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }
  // Prisma 7 with the pg driver adapter wraps the PostgreSQL 23505 detail
  // under `meta.driverAdapterError.cause.constraint.index` (verified against
  // PostgreSQL 16). Read only the explicit index name, never `target`.
  const adapterError = meta['driverAdapterError'];
  if (typeof adapterError !== 'object' || adapterError === null) {
    return null;
  }
  const cause = (adapterError as Record<string, unknown>)['cause'];
  if (typeof cause !== 'object' || cause === null) {
    return null;
  }
  const constraint = (cause as Record<string, unknown>)['constraint'];
  if (typeof constraint === 'string' && constraint.length > 0) {
    return constraint;
  }
  if (typeof constraint !== 'object' || constraint === null) {
    return null;
  }
  const index = (constraint as Record<string, unknown>)['index'];
  return typeof index === 'string' && index.length > 0 ? index : null;
}

function violatedUniqueIndex(error: unknown): string | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
    return null;
  }
  const meta: unknown = error.meta;
  if (typeof meta !== 'object' || meta === null) {
    return null;
  }
  // `meta.target` (string or array) is a field/column list, not a reliable
  // name for a specific partial unique index. Ignore it so an unknown or
  // ambiguous constraint is never retried.
  return explicitUniqueIndexName(meta as Record<string, unknown>);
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
 * Authorization boundary (Task 02.48-B2, H-2): no HTTP controller is exposed.
 * Every privileged grant lifecycle method (`grantPlatformRole`,
 * `revokePlatformRole`, `grantPermission`, `revokePermission`) asks the
 * injected `AuthorizationProvider` for `role:manage`. When no provider is
 * configured, when the provider throws, or when the decision is not
 * `{ allowed: true }`, the operation is denied with 403 before any read or
 * write. An `actorId`, module visibility or a role label is never treated as
 * authorization. Production registers PersistedAuthorizationProvider through
 * AuthModule; missing wiring still fails closed.
 *
 * Revoke semantics (Task 02.48-B2, M-3): `revokePermission(actorId, grantId)`
 * revokes only the referenced grant row. It does not revoke a replacement or
 * a later grant for the same tuple. Historical rows are kept
 * (`revoked_at`/`revoked_by`, no hard delete). Tuple-level revocation (revoke
 * every active grant for a user+permission[+company] tuple) is a separate
 * unresolved contract and is not implemented here.
 *
 * Task 02.48-B3-R1: all UUID inputs are validated and canonicalized to
 * lowercase at this service boundary before queries, comparisons, writes or
 * audit. Company-scoped membership cleanup is no longer part of this service;
 * it lives in the narrow internal `AdminMembershipGrantCleanup` contract.
 * Platform-role self-grant is intentionally not restricted here; the approved
 * self-grant ban covers individual `UserPermission` grants. The platform-role
 * self-grant policy remains an open owner decision.
 *
 * The service also enforces the approved data rules that do not depend on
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
    @Optional()
    @Inject(AUTHORIZATION_PROVIDER)
    private readonly authorization?: AuthorizationProvider,
  ) {}

  async grantPlatformRole(
    actorId: string,
    input: GrantPlatformRoleInput,
  ): Promise<UserRole> {
    const actor = requireUuid(actorId);
    await requireAuthorization(this.authorization, {
      actorUserId: actor,
      permission: GRANT_MANAGEMENT_PERMISSION,
      companyId: null,
    });
    const { userId, roleId } = normalizeGrantPlatformRoleInput(input);

    return this.runWithNamedIndexRetry(['user_roles_active_unique'], () =>
      this.repository.transaction(async (tx) => {
        const targetUser = await this.repository.findUserById(tx, userId);
        if (
          targetUser === null ||
          targetUser.status !== 'active' ||
          targetUser.deletedAt !== null
        ) {
          throw new UnprocessableEntityException();
        }

        const role = await this.repository.findRoleById(tx, roleId);
        if (role === null || role.scope !== 'platform') {
          throw new UnprocessableEntityException();
        }

        const existing = await this.repository.lockActivePlatformRole(tx, userId, roleId);
        if (existing !== null) {
          return existing;
        }

        const created = await this.repository.createUserRole(tx, {
          id: randomUUID(),
          userId,
          roleId,
          grantedBy: actor,
          revokedAt: null,
          revokedBy: null,
        });
        await this.recordAudit(tx, actor, {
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
    const actor = requireUuid(actorId);
    await requireAuthorization(this.authorization, {
      actorUserId: actor,
      permission: GRANT_MANAGEMENT_PERMISSION,
      companyId: null,
    });
    const { userId, roleId } = normalizeGrantPlatformRoleInput(input);

    return this.runMappedTransaction(async (tx) => {
      const active = await this.repository.lockActivePlatformRole(tx, userId, roleId);
      if (active === null) {
        return null;
      }

      const revoked = await this.repository.updateUserRole(tx, active.id, {
        revokedAt: new Date(),
        revokedBy: actor,
      });
      await this.recordAudit(tx, actor, {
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
    const actor = requireUuid(actorId);
    const { userId, permissionId, companyId } = normalizeGrantPermissionTargets(
      actor,
      input,
    );
    await requireAuthorization(this.authorization, {
      actorUserId: actor,
      permission: GRANT_MANAGEMENT_PERMISSION,
      companyId,
    });

    // Pre-transaction validation checks the Date type and validity only. The
    // binding expiry decision uses fresh database time after the membership
    // and grant locks are held, so application/database clock skew cannot
    // reject a valid expiry.
    const reason = validateReason(input.reason);
    const expiresAt = validateExpiresAt(input.expiresAt);

    const expectedIndex =
      companyId === null
        ? 'user_permissions_global_unique'
        : 'user_permissions_company_unique';

    return this.runWithNamedIndexRetry([expectedIndex], () =>
      this.repository.transaction(async (tx) => {
        const permission = await this.repository.findPermissionById(tx, permissionId);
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
            userId,
            'share',
          );
          if (membership === null || membership.status !== 'active') {
            throw new UnprocessableEntityException();
          }
        }

        const existing = await this.repository.lockActiveUserPermissionForTuple(
          tx,
          userId,
          permissionId,
          companyId,
        );

        // Fresh database-clock time (`clock_timestamp()`), read after the
        // locks are held. Every retry opens a new transaction and reads the
        // time again.
        const now = await this.repository.currentDatabaseTime(tx);
        if (expiresAt.getTime() <= now.getTime()) {
          throw new UnprocessableEntityException();
        }

        if (existing !== null) {
          if (existing.expiresAt.getTime() > now.getTime()) {
            return existing;
          }
          await this.revokeExpiredPermission(tx, actor, existing, now);
        }

        const created = await this.repository.createUserPermission(tx, {
          id: randomUUID(),
          userId,
          permissionId,
          companyId,
          grantedBy: actor,
          reason,
          expiresAt,
          revokedAt: null,
          revokedBy: null,
        });
        await this.recordAudit(tx, actor, {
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

  /**
   * Revoke one grant row by id (Task 02.48-B2, M-3).
   *
   * Only the referenced row is revoked. A replacement or later grant for the
   * same user+permission[+company] tuple is not affected. History is kept.
   */
  async revokePermission(actorId: string, grantId: string): Promise<UserPermission | null> {
    const actor = requireUuid(actorId);
    const id = requireUuid(grantId);
    await requireAuthorization(this.authorization, {
      actorUserId: actor,
      permission: GRANT_MANAGEMENT_PERMISSION,
      companyId: null,
    });

    return this.runMappedTransaction(async (tx) => {
      const current = await this.repository.findUserPermissionById(tx, id);
      if (current === null) {
        throw new NotFoundException();
      }
      if (current.revokedAt !== null) {
        return null;
      }

      if (current.companyId !== null) {
        await this.repository.lockMembership(tx, current.companyId, current.userId, 'share');
      }

      const active = await this.repository.lockActiveUserPermissionById(tx, id);
      if (active === null) {
        return null;
      }

      const revoked = await this.repository.updateUserPermission(tx, active.id, {
        revokedAt: new Date(),
        revokedBy: actor,
      });
      await this.recordAudit(tx, actor, {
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

  async approveCompany(
    actorId: string,
    inputOrId: unknown,
    reason?: unknown,
  ): Promise<Company> {
    return this.transitionCompany(
      actorId,
      inputOrId,
      reason,
      CompanyStatus.verified,
      [CompanyStatus.pending],
      'admin.company.verified',
      false,
      (now) => ({
        verifiedAt: now,
        verifiedBy: requireUuid(actorId),
        suspendedAt: null,
        suspendedReason: null,
      }),
    );
  }

  async rejectCompany(
    actorId: string,
    inputOrId: unknown,
    reason?: unknown,
  ): Promise<Company> {
    return this.transitionCompany(
      actorId,
      inputOrId,
      reason,
      CompanyStatus.rejected,
      [CompanyStatus.pending],
      'admin.company.rejected',
      true,
      () => ({
        verifiedAt: null,
        verifiedBy: null,
        suspendedAt: null,
        suspendedReason: null,
      }),
    );
  }

  async suspendCompany(
    actorId: string,
    inputOrId: unknown,
    reason?: unknown,
  ): Promise<Company> {
    return this.transitionCompany(
      actorId,
      inputOrId,
      reason,
      CompanyStatus.suspended,
      [CompanyStatus.verified],
      'admin.company.suspended',
      true,
      (now) => ({
        suspendedAt: now,
        suspendedReason:
          typeof reason === 'string' ? reason.trim() : (reason as string),
      }),
    );
  }

  async restoreCompany(
    actorId: string,
    inputOrId: unknown,
    reason?: unknown,
  ): Promise<Company> {
    return this.transitionCompany(
      actorId,
      inputOrId,
      reason,
      CompanyStatus.verified,
      [CompanyStatus.suspended],
      'admin.company.restored',
      false,
      (now) => ({
        suspendedAt: null,
        suspendedReason: null,
        verifiedAt: now,
        verifiedBy: requireUuid(actorId),
      }),
    );
  }

  async reconsiderCompany(
    actorId: string,
    inputOrId: unknown,
    reason?: unknown,
  ): Promise<Company> {
    return this.transitionCompany(
      actorId,
      inputOrId,
      reason,
      CompanyStatus.pending,
      [CompanyStatus.rejected],
      'admin.company.reconsidered',
      false,
      () => ({
        verifiedAt: null,
        verifiedBy: null,
        suspendedAt: null,
        suspendedReason: null,
      }),
    );
  }

  private normalizeCompanyTransitionInput(
    inputOrId: unknown,
    reasonInput: unknown,
  ): { companyId: string; reason: string | undefined } {
    let companyIdInput: unknown;
    let reasonValue: unknown = reasonInput;
    if (typeof inputOrId === 'string') {
      companyIdInput = inputOrId;
    } else if (inputOrId !== null && typeof inputOrId === 'object') {
      const record = inputOrId as Record<string, unknown>;
      companyIdInput =
        record.companyId ?? record.id ?? record.targetCompanyId ?? record.company;
      if (reasonValue === undefined) {
        reasonValue = record.reason ?? record.suspensionReason ?? record.note;
      }
    } else {
      companyIdInput = inputOrId;
    }

    const companyId = requireUuid(companyIdInput);
    let reason: string | undefined;
    if (reasonValue !== undefined && reasonValue !== null) {
      reason = validateReason(reasonValue);
    }
    return { companyId, reason };
  }

  private async transitionCompany(
    actorId: string,
    inputOrId: unknown,
    reasonInput: unknown,
    toStatus: CompanyStatus,
    allowedFrom: CompanyStatus[],
    action: string,
    requireReason: boolean,
    buildUpdate: (now: Date) => Prisma.CompanyUncheckedUpdateInput,
  ): Promise<Company> {
    const actor = requireUuid(actorId);
    const { companyId, reason } = this.normalizeCompanyTransitionInput(
      inputOrId,
      reasonInput,
    );
    if (requireReason && reason === undefined) {
      throw new UnprocessableEntityException();
    }

    await requireAuthorization(this.authorization, {
      actorUserId: actor,
      permission: 'dealer:moderate',
      companyId: null,
    });

    return this.repository.transaction(async (tx) => {
      const locked = await this.repository.lockCompanyById(tx, companyId);
      if (
        locked === null ||
        locked.deletedAt !== null ||
        locked.type !== CompanyType.dealer
      ) {
        throw new NotFoundException();
      }
      if (canonicalUuid(locked.primaryUserId) === actor) {
        throw new ForbiddenException();
      }
      const activeMembership = await this.repository.findActiveCompanyMembership(
        tx,
        companyId,
        actor,
      );
      if (activeMembership !== null && activeMembership.status === 'active') {
        throw new ForbiddenException();
      }
      if (!allowedFrom.includes(locked.status as CompanyStatus)) {
        throw new ConflictException();
      }

      const now = new Date();
      const data: Prisma.CompanyUncheckedUpdateInput = {
        status: toStatus,
        ...buildUpdate(now),
      };
      if (reason !== undefined && toStatus === CompanyStatus.suspended) {
        data.suspendedReason = reason;
      }

      const updated = await this.repository.updateCompany(tx, companyId, data);
      await this.audit.record(tx, {
        actorUserId: actor,
        actorType: AuditActorType.user,
        action,
        entityType: 'Company',
        entityId: companyId,
        companyId,
        before: {
          status: locked.status,
          verifiedAt: locked.verifiedAt,
          verifiedBy: locked.verifiedBy,
          suspendedAt: locked.suspendedAt,
          suspendedReason: locked.suspendedReason,
        },
        after: {
          status: updated.status,
          verifiedAt: updated.verifiedAt,
          verifiedBy: updated.verifiedBy,
          suspendedAt: updated.suspendedAt,
          suspendedReason: updated.suspendedReason,
          reason: reason ?? null,
        },
      });
      return updated;
    });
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

function normalizeGrantPlatformRoleInput(
  input: GrantPlatformRoleInput | RevokePlatformRoleInput,
): { userId: string; roleId: string } {
  if (input === null || typeof input !== 'object') {
    throw new UnprocessableEntityException();
  }
  return {
    userId: requireUuid(input.userId),
    roleId: requireUuid(input.roleId),
  };
}

function normalizeGrantPermissionTargets(
  actorId: string,
  input: GrantPermissionInput,
): { userId: string; permissionId: string; companyId: string | null } {
  if (input === null || typeof input !== 'object') {
    throw new UnprocessableEntityException();
  }
  const userId = requireUuid(input.userId);
  const permissionId = requireUuid(input.permissionId);
  const companyId =
    input.companyId === undefined || input.companyId === null
      ? null
      : requireUuid(input.companyId);
  if (actorId === userId) {
    throw new UnprocessableEntityException();
  }
  return { userId, permissionId, companyId };
}

