import { randomUUID } from 'node:crypto';

import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { AuditActorType } from '../generated/prisma/enums.js';
import { Prisma } from '../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { canonicalUuid } from '../common/uuid.js';
import { PROVISIONAL_ADMIN_AUDIT_ACTIONS } from './admin.audit.js';
import { AdminRepository } from './admin.repository.js';

const SUPER_ADMIN_ROLE_CODE = 'super_admin';
const SUPER_ADMIN_ROLE_NAME = 'Super Admin';
const BOOTSTRAP_PERMISSIONS = ['role:manage', 'settings:manage'] as const;

export interface PlatformOperatorBootstrapReport {
  readonly userId: string;
  readonly roleId: string;
  readonly roleCreated: boolean;
  readonly permissionIds: readonly string[];
  readonly permissionsCreated: readonly string[];
  readonly mappingCreatedCount: number;
  readonly roleAssigned: boolean;
}

@Injectable()
export class PlatformOperatorBootstrapService {
  constructor(
    @Inject(AdminRepository) private readonly repository: AdminRepository,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async bootstrapFirstSuperAdmin(
    targetUserId: string,
  ): Promise<PlatformOperatorBootstrapReport> {
    const userId = this.requireUuid(targetUserId);

    return this.repository.transaction(async (tx) => {
      await this.repository.lockBootstrapAuthority(tx);

      const hasAuthority =
        await this.repository.hasActivePlatformRoleManageAuthority(tx);
      if (hasAuthority) {
        throw new ConflictException();
      }

      const user = await this.repository.findUserById(tx, userId);
      if (user === null) {
        throw new NotFoundException();
      }
      if (user.status !== 'active' || user.deletedAt !== null) {
        throw new UnprocessableEntityException();
      }

      const roleResult = await this.ensureRole(tx);
      const permissionResults = await this.ensurePermissions(tx);
      const mappingCreatedCount = await this.ensureMappings(
        tx,
        roleResult.role.id,
        permissionResults.map((item) => item.permission.id),
      );

      const existingAssignment = await this.repository.findUserRole(
        tx,
        userId,
        roleResult.role.id,
      );
      let roleAssigned = false;
      if (existingAssignment === null) {
        const created = await this.repository.createUserRole(tx, {
          id: randomUUID(),
          userId,
          roleId: roleResult.role.id,
          grantedBy: null,
          revokedAt: null,
          revokedBy: null,
        });
        await this.audit.record(tx, {
          actorType: AuditActorType.system,
          action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.platformRoleGranted,
          entityType: 'UserRole',
          entityId: created.id,
          after: {
            id: created.id,
            userId,
            roleId: roleResult.role.id,
            grantedBy: null,
            revokedAt: null,
            revokedBy: null,
          },
        });
        roleAssigned = true;
      }

      return {
        userId,
        roleId: roleResult.role.id,
        roleCreated: roleResult.created,
        permissionIds: permissionResults.map((item) => item.permission.id),
        permissionsCreated: permissionResults
          .filter((item) => item.created)
          .map((item) => item.permission.code),
        mappingCreatedCount,
        roleAssigned,
      };
    });
  }

  private requireUuid(value: unknown): string {
    const result = canonicalUuid(value);
    if (result === null) {
      throw new UnprocessableEntityException();
    }
    return result;
  }

  private async ensureRole(
    tx: Prisma.TransactionClient,
  ): Promise<{ role: { id: string; code: string; name: string; scope: string }; created: boolean }> {
    const existing = await this.repository.findRoleByCode(tx, SUPER_ADMIN_ROLE_CODE);
    if (existing !== null) {
      if (existing.scope !== 'platform') {
        throw new UnprocessableEntityException();
      }
      return {
        role: {
          id: existing.id,
          code: existing.code,
          name: existing.name,
          scope: existing.scope,
        },
        created: false,
      };
    }

    const createdRole = await this.repository.createRole(tx, {
      id: randomUUID(),
      code: SUPER_ADMIN_ROLE_CODE,
      name: SUPER_ADMIN_ROLE_NAME,
      scope: 'platform',
    });
    await this.audit.record(tx, {
      actorType: AuditActorType.system,
      action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.roleCreated,
      entityType: 'Role',
      entityId: createdRole.id,
      after: {
        id: createdRole.id,
        code: createdRole.code,
        name: createdRole.name,
        scope: createdRole.scope,
      },
    });

    return {
      role: {
        id: createdRole.id,
        code: createdRole.code,
        name: createdRole.name,
        scope: createdRole.scope,
      },
      created: true,
    };
  }

  private async ensurePermissions(
    tx: Prisma.TransactionClient,
  ): Promise<
    ReadonlyArray<{
      permission: { id: string; code: string };
      created: boolean;
    }>
  > {
    const results = [];
    for (const code of BOOTSTRAP_PERMISSIONS) {
      const existing = await this.repository.findPermissionByCode(tx, code);
      if (existing !== null) {
        results.push({ permission: { id: existing.id, code: existing.code }, created: false });
        continue;
      }

      const createdPermission = await this.repository.createPermission(tx, {
        id: randomUUID(),
        code,
        description: 'Bootstrap Super Admin authority',
      });
      await this.audit.record(tx, {
        actorType: AuditActorType.system,
        action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.permissionCreated,
        entityType: 'Permission',
        entityId: createdPermission.id,
        after: {
          id: createdPermission.id,
          code: createdPermission.code,
          description: createdPermission.description,
        },
      });
      results.push({
        permission: { id: createdPermission.id, code: createdPermission.code },
        created: true,
      });
    }
    return results;
  }

  private async ensureMappings(
    tx: Prisma.TransactionClient,
    roleId: string,
    permissionIds: readonly string[],
  ): Promise<number> {
    let createdCount = 0;
    for (const permissionId of permissionIds) {
      const existing = await this.repository.findRolePermission(tx, roleId, permissionId);
      if (existing !== null) {
        continue;
      }
      await this.repository.createRolePermission(tx, {
        roleId,
        permissionId,
      });
      await this.audit.record(tx, {
        actorType: AuditActorType.system,
        action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.rolePermissionMapped,
        entityType: 'RolePermission',
        entityId: `${roleId}:${permissionId}`,
        after: { roleId, permissionId },
      });
      createdCount += 1;
    }
    return createdCount;
  }
}
