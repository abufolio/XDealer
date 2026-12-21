import { Inject, Injectable, UnprocessableEntityException } from '@nestjs/common';

import { AuditActorType } from '../generated/prisma/enums.js';
import type { Prisma, UserPermission } from '../generated/prisma/client.js';
import { canonicalUuid } from '../common/uuid.js';
import { AuditService } from '../audit/audit.service.js';
import {
  PROVISIONAL_ADMIN_AUDIT_ACTIONS,
  type UserPermissionAuditSnapshot,
} from './admin.audit.js';
import { AdminRepository } from './admin.repository.js';
import type { AdminTransaction } from './admin.types.js';

/**
 * Trusted internal capability for removing company-scoped grants when a
 * membership is removed.
 *
 * This contract is narrow on purpose: AdminModule does not export the full
 * `AdminService` grant-management API. Only the authenticated membership
 * lifecycle (`CompanyMembersService.revokeMembership`) may consume this
 * capability, and it must pass authorization and the caller-owned transaction.
 * TypeScript module visibility is not runtime authorization; the membership
 * lifecycle remains responsible for the authorization check before invoking
 * this capability.
 *
 * Behavior preserved from Task 02.48-B2:
 * - The caller owns `tx`; this service never opens, commits or rolls back a
 *   transaction.
 * - Lock order is membership FOR SHARE, then active company-scoped grant ids
 *   read ascending without a row lock, then each grant row locked FOR UPDATE
 *   individually in ascending id order.
 * - Revoked, missing, foreign-user or foreign-company rows are skipped after
 *   the lock. UUID inputs and database row UUIDs are canonical lowercase
 *   strings, so caller casing cannot bypass the eligibility comparison.
 * - Every revoked row writes an audit event through `AuditService.record(tx,
 *   input)` in the same transaction. Audit and persistence failures propagate
 *   so the caller rolls back the whole operation.
 * - Idempotent: no active grant returns 0.
 */
function requireUuid(value: unknown): string {
  const canonical = canonicalUuid(value);
  if (canonical === null) {
    throw new UnprocessableEntityException();
  }
  return canonical;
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

@Injectable()
export class AdminMembershipGrantCleanup {
  constructor(
    @Inject(AdminRepository) private readonly repository: AdminRepository,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async revokeCompanyScopedGrants(
    userId: string,
    companyId: string,
    actorId: string,
    tx: AdminTransaction,
  ): Promise<number> {
    const canonicalUserId = requireUuid(userId);
    const canonicalCompanyId = requireUuid(companyId);
    const canonicalActorId = requireUuid(actorId);
    if (typeof tx !== 'object' || tx === null) {
      throw new UnprocessableEntityException();
    }

    await this.repository.lockMembership(
      tx,
      canonicalCompanyId,
      canonicalUserId,
      'share',
    );
    const grantIds = await this.repository.findActiveCompanyScopedGrantIds(
      tx,
      canonicalUserId,
      canonicalCompanyId,
    );
    const orderedIds = [...grantIds].sort();

    const now = new Date();
    let revokedCount = 0;
    for (const grantId of orderedIds) {
      const locked = await this.repository.lockUserPermissionById(tx, grantId);
      if (locked === null) {
        continue;
      }
      const lockedUserId = canonicalUuid(locked.userId);
      const lockedCompanyId = canonicalUuid(locked.companyId);
      if (
        locked.revokedAt !== null ||
        lockedUserId !== canonicalUserId ||
        lockedCompanyId !== canonicalCompanyId
      ) {
        continue;
      }
      const revoked = await this.repository.updateUserPermission(tx, locked.id, {
        revokedAt: now,
        revokedBy: canonicalActorId,
      });
      await this.recordAudit(tx, canonicalActorId, {
        action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.permissionRevoked,
        entityType: 'UserPermission',
        entityId: revoked.id,
        companyId: canonicalCompanyId,
        before: toSnapshotPermission(locked),
        after: toSnapshotPermission(revoked),
      });
      revokedCount += 1;
    }
    return revokedCount;
  }

  private async recordAudit(
    tx: Prisma.TransactionClient,
    actorId: string,
    input: {
      action: string;
      entityType: string;
      entityId: string;
      companyId: string;
      before: UserPermissionAuditSnapshot;
      after: UserPermissionAuditSnapshot;
    },
  ): Promise<void> {
    await this.audit.record(tx, {
      ...input,
      actorUserId: actorId,
      actorType: AuditActorType.user,
    });
  }
}
