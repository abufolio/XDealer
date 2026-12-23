import { randomUUID } from 'node:crypto';

import {
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AUTHORIZATION_CATALOG,
  type AuthorizationPermissionCode,
  type AuthorizationRoleDefinition,
} from '@xdealer/shared';

import { AuditActorType } from '../generated/prisma/enums.js';
import type { Permission, Role } from '../generated/prisma/client.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  AUTHORIZATION_PROVIDER,
  requireAuthorization,
  type AuthorizationProvider,
} from '../common/authorization.js';
import { canonicalUuid } from '../common/uuid.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuditRecordInput } from '../audit/audit.types.js';
import { PROVISIONAL_ADMIN_AUDIT_ACTIONS } from './admin.audit.js';
import { AdminRepository } from './admin.repository.js';

const ROLE_MANAGEMENT_PERMISSION = 'role:manage';
const CATALOG_MODERATOR_ROLE_CODE = 'catalog_moderator';

const PERMISSION_DEFINITIONS_BY_CODE = new Map<
  string,
  { readonly code: AuthorizationPermissionCode; readonly description: string }
>(
  AUTHORIZATION_CATALOG.permissions.map((definition) => [
    definition.code,
    definition,
  ]),
);

function getRoleDefinition(code: string): AuthorizationRoleDefinition {
  const role = AUTHORIZATION_CATALOG.roles.find(
    (definition) => definition.code === code,
  );
  if (role === undefined) {
    throw new Error(`Missing authorization role definition: ${code}`);
  }
  return role;
}

function getPermissionDefinition(
  code: AuthorizationPermissionCode,
): { readonly code: AuthorizationPermissionCode; readonly description: string } {
  const definition = PERMISSION_DEFINITIONS_BY_CODE.get(code);
  if (definition === undefined) {
    throw new Error(`Missing authorization permission definition: ${code}`);
  }
  return definition;
}

export interface CatalogProvisioningOptions {
  readonly dryRun?: boolean;
}

export interface ProvisionedPermissionReport {
  readonly code: string;
  readonly id: string;
  readonly created: boolean;
  readonly description: string | null;
}

export interface ProvisionedMappingReport {
  readonly roleId: string;
  readonly permissionId: string;
  readonly permissionCode: string;
  readonly created: boolean;
}

export interface ProvisionedRoleReport {
  readonly code: string;
  readonly id: string;
  readonly created: boolean;
  readonly scope: 'platform' | 'company';
}

export interface CatalogModeratorProvisioningReport {
  readonly dryRun: boolean;
  readonly role: ProvisionedRoleReport;
  readonly permissions: readonly ProvisionedPermissionReport[];
  readonly mappings: readonly ProvisionedMappingReport[];
}

export interface SystemCatalogProvisioningReport {
  readonly dryRun: boolean;
  readonly roles: readonly ProvisionedRoleReport[];
  readonly permissions: readonly ProvisionedPermissionReport[];
  readonly mappings: readonly ProvisionedMappingReport[];
}

export interface EnsurePermissionResult {
  readonly permission: Pick<Permission, 'id' | 'code' | 'description'>;
  readonly created: boolean;
}

export interface EnsureRoleResult {
  readonly role: Pick<Role, 'id' | 'code' | 'name' | 'scope'>;
  readonly created: boolean;
}

export interface EnsureRolePermissionResult {
  readonly created: boolean;
  readonly roleId: string;
  readonly permissionId: string;
}

function requireUuid(value: unknown): string {
  const canonical = canonicalUuid(value);
  if (canonical === null) {
    throw new UnprocessableEntityException();
  }
  return canonical;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

@Injectable()
export class AuthorizationCatalogProvisioningService {
  constructor(
    @Inject(AdminRepository) private readonly repository: AdminRepository,
    @Inject(AuditService) private readonly audit: AuditService,
    @Optional()
    @Inject(AUTHORIZATION_PROVIDER)
    private readonly authorization?: AuthorizationProvider,
  ) {}

  async provisionCatalogModeratorRole(
    actorId: string,
    options: CatalogProvisioningOptions = {},
  ): Promise<CatalogModeratorProvisioningReport> {
    return this.provisionPlatformCatalogModeratorRole(actorId, options);
  }

  async provisionPlatformCatalogModeratorRole(
    actorId: string,
    options: CatalogProvisioningOptions = {},
  ): Promise<CatalogModeratorProvisioningReport> {
    const actor = requireUuid(actorId);
    await requireAuthorization(this.authorization, {
      actorUserId: actor,
      permission: ROLE_MANAGEMENT_PERMISSION,
      companyId: null,
    });

    const dryRun = options.dryRun === true;
    const roleDefinition = getRoleDefinition(CATALOG_MODERATOR_ROLE_CODE);

    return this.repository.transaction(async (tx) => {
      await this.repository.lockCatalogProvisioning(tx);
      const result = await this.provisionRoleInTransaction(
        tx,
        actor,
        roleDefinition,
        dryRun,
      );
      return { dryRun, ...result };
    });
  }

  async provisionSystemCatalog(
    actorId: string,
    options: CatalogProvisioningOptions = {},
  ): Promise<SystemCatalogProvisioningReport> {
    const actor = requireUuid(actorId);
    await requireAuthorization(this.authorization, {
      actorUserId: actor,
      permission: ROLE_MANAGEMENT_PERMISSION,
      companyId: null,
    });

    const dryRun = options.dryRun === true;

    return this.repository.transaction(async (tx) => {
      await this.repository.lockCatalogProvisioning(tx);

      const permissionResults: ProvisionedPermissionReport[] = [];
      const permissionResultsByCode = new Map<string, EnsurePermissionResult>();
      for (const definition of AUTHORIZATION_CATALOG.permissions) {
        const permissionResult = await this.ensurePermissionInTransaction(
          tx,
          actor,
          {
            code: definition.code,
            description: definition.description,
          },
          dryRun,
        );
        permissionResultsByCode.set(definition.code, permissionResult);
        permissionResults.push({
          code: permissionResult.permission.code,
          id: permissionResult.permission.id,
          created: permissionResult.created,
          description: permissionResult.permission.description ?? null,
        });
      }

      const roleResults: ProvisionedRoleReport[] = [];
      const mappingResults: ProvisionedMappingReport[] = [];
      for (const roleDefinition of AUTHORIZATION_CATALOG.roles) {
        const result = await this.provisionRoleInTransaction(
          tx,
          actor,
          roleDefinition,
          dryRun,
          permissionResultsByCode,
        );
        roleResults.push(result.role);
        mappingResults.push(...result.mappings);
      }

      return {
        dryRun,
        roles: roleResults,
        permissions: permissionResults,
        mappings: mappingResults,
      };
    });
  }

  async provisionPlatformCatalogModerator(
    actorId: string,
    options: CatalogProvisioningOptions = {},
  ): Promise<CatalogModeratorProvisioningReport> {
    return this.provisionPlatformCatalogModeratorRole(actorId, options);
  }

  async provisionCatalogModerator(
    actorId: string,
    options: CatalogProvisioningOptions = {},
  ): Promise<CatalogModeratorProvisioningReport> {
    return this.provisionPlatformCatalogModeratorRole(actorId, options);
  }

  async ensureCatalogModeratorRole(
    actorId: string,
    options: CatalogProvisioningOptions = {},
  ): Promise<CatalogModeratorProvisioningReport> {
    return this.provisionPlatformCatalogModeratorRole(actorId, options);
  }

  async ensurePlatformCatalogModeratorRole(
    actorId: string,
    options: CatalogProvisioningOptions = {},
  ): Promise<CatalogModeratorProvisioningReport> {
    return this.provisionPlatformCatalogModeratorRole(actorId, options);
  }

  async ensurePermission(
    actorId: string,
    input: { code: string; description?: string | null },
    options: CatalogProvisioningOptions = {},
  ): Promise<EnsurePermissionResult> {
    const actor = requireUuid(actorId);
    await requireAuthorization(this.authorization, {
      actorUserId: actor,
      permission: ROLE_MANAGEMENT_PERMISSION,
      companyId: null,
    });

    if (!isRecord(input) || typeof input.code !== 'string' || input.code.length === 0) {
      throw new UnprocessableEntityException();
    }

    const dryRun = options.dryRun === true;
    return this.repository.transaction(async (tx) =>
      this.ensurePermissionInTransaction(
        tx,
        actor,
        {
          code: input.code,
          description:
            input.description === undefined ? null : input.description,
        },
        dryRun,
      ),
    );
  }

  async ensureRole(
    actorId: string,
    input: { code: string; name: string; scope: 'platform' | 'company' },
    options: CatalogProvisioningOptions = {},
  ): Promise<EnsureRoleResult> {
    const actor = requireUuid(actorId);
    await requireAuthorization(this.authorization, {
      actorUserId: actor,
      permission: ROLE_MANAGEMENT_PERMISSION,
      companyId: null,
    });

    if (
      !isRecord(input) ||
      typeof input.code !== 'string' ||
      input.code.length === 0 ||
      typeof input.name !== 'string' ||
      input.name.length === 0 ||
      (input.scope !== 'platform' && input.scope !== 'company')
    ) {
      throw new UnprocessableEntityException();
    }

    const dryRun = options.dryRun === true;
    return this.repository.transaction(async (tx) =>
      this.ensureRoleInTransaction(tx, actor, input, dryRun),
    );
  }

  async ensureRolePermission(
    actorId: string,
    input:
      | { roleId: string; permissionId: string }
      | { roleCode: string; permissionCode: string },
    options: CatalogProvisioningOptions = {},
  ): Promise<EnsureRolePermissionResult> {
    const actor = requireUuid(actorId);
    await requireAuthorization(this.authorization, {
      actorUserId: actor,
      permission: ROLE_MANAGEMENT_PERMISSION,
      companyId: null,
    });

    const dryRun = options.dryRun === true;

    return this.repository.transaction(async (tx) => {
      let roleId: string;
      let permissionId: string;

      const record = isRecord(input) ? (input as Record<string, unknown>) : null;
      const roleIdValue = record?.['roleId'];
      const permissionIdValue = record?.['permissionId'];
      const roleCodeValue = record?.['roleCode'];
      const permissionCodeValue = record?.['permissionCode'];

      if (
        typeof roleIdValue === 'string' &&
        typeof permissionIdValue === 'string'
      ) {
        roleId = requireUuid(roleIdValue);
        permissionId = requireUuid(permissionIdValue);
        const permission = await this.repository.findPermissionById(tx, permissionId);
        if (permission === null) {
          throw new NotFoundException();
        }
        const role = await this.repository.findRoleById(tx, roleId);
        if (role === null) {
          throw new NotFoundException();
        }
      } else if (
        typeof roleCodeValue === 'string' &&
        typeof permissionCodeValue === 'string'
      ) {
        const role = await this.repository.findRoleByCode(tx, roleCodeValue);
        const permission = await this.repository.findPermissionByCode(
          tx,
          permissionCodeValue,
        );
        if (role === null || permission === null) {
          throw new NotFoundException();
        }
        roleId = role.id;
        permissionId = permission.id;
      } else {
        throw new UnprocessableEntityException();
      }

      const result = await this.ensureRolePermissionInTransaction(
        tx,
        actor,
        { roleId, permissionId },
        dryRun,
      );
      return {
        created: result.created,
        roleId,
        permissionId,
      };
    });
  }

  async ensureRolePermissionMapping(
    actorId: string,
    input:
      | { roleId: string; permissionId: string }
      | { roleCode: string; permissionCode: string },
    options: CatalogProvisioningOptions = {},
  ): Promise<EnsureRolePermissionResult> {
    return this.ensureRolePermission(actorId, input, options);
  }

  private async provisionRoleInTransaction(
    tx: Prisma.TransactionClient,
    actor: string,
    roleDefinition: AuthorizationRoleDefinition,
    dryRun: boolean,
    permissionResultsByCode?: ReadonlyMap<string, EnsurePermissionResult>,
  ): Promise<{
    readonly role: ProvisionedRoleReport;
    readonly permissions: ProvisionedPermissionReport[];
    readonly mappings: ProvisionedMappingReport[];
  }> {
    const roleResult = await this.ensureRoleInTransaction(
      tx,
      actor,
      {
        code: roleDefinition.code,
        name: roleDefinition.name,
        scope: roleDefinition.scope,
      },
      dryRun,
    );

    const existingPermissionCodes = await this.repository.findRolePermissionCodes(
      tx,
      roleResult.role.id,
    );
    const expectedCodes = new Set<string>(roleDefinition.permissions);
    if (existingPermissionCodes.some((code) => !expectedCodes.has(code))) {
      throw new UnprocessableEntityException();
    }

    const permissionResults: ProvisionedPermissionReport[] = [];
    const mappingResults: ProvisionedMappingReport[] = [];
    for (const permissionCode of roleDefinition.permissions) {
      let permissionResult = permissionResultsByCode?.get(permissionCode);
      if (permissionResult === undefined) {
        permissionResult = await this.ensurePermissionInTransaction(
          tx,
          actor,
          getPermissionDefinition(permissionCode),
          dryRun,
        );
      }
      permissionResults.push({
        code: permissionResult.permission.code,
        id: permissionResult.permission.id,
        created: permissionResult.created,
        description: permissionResult.permission.description ?? null,
      });

      const mappingResult = await this.ensureRolePermissionInTransaction(
        tx,
        actor,
        {
          roleId: roleResult.role.id,
          permissionId: permissionResult.permission.id,
        },
        dryRun,
      );
      mappingResults.push({
        roleId: roleResult.role.id,
        permissionId: permissionResult.permission.id,
        permissionCode: permissionResult.permission.code,
        created: mappingResult.created,
      });
    }

    return {
      role: {
        code: roleResult.role.code,
        id: roleResult.role.id,
        created: roleResult.created,
        scope: roleResult.role.scope as 'platform' | 'company',
      },
      permissions: permissionResults,
      mappings: mappingResults,
    };
  }

  private async ensureRoleInTransaction(
    tx: Prisma.TransactionClient,
    actor: string,
    input: { code: string; name: string; scope: 'platform' | 'company' },
    dryRun: boolean,
  ): Promise<EnsureRoleResult> {
    const existing = await this.repository.findRoleByCode(tx, input.code);
    if (existing !== null) {
      if (existing.scope !== input.scope || existing.name !== input.name) {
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

    if (dryRun) {
      return {
        role: {
          id: randomUUID(),
          code: input.code,
          name: input.name,
          scope: input.scope,
        },
        created: true,
      };
    }

    const createdRole = await this.repository.createRole(tx, {
      id: randomUUID(),
      code: input.code,
      name: input.name,
      scope: input.scope,
    });
    await this.audit.record(tx, {
      actorUserId: actor,
      actorType: AuditActorType.user,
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

  private async ensurePermissionInTransaction(
    tx: Prisma.TransactionClient,
    actor: string,
    input: { code: string; description: string | null },
    dryRun: boolean,
  ): Promise<EnsurePermissionResult> {
    const existing = await this.repository.findPermissionByCode(tx, input.code);
    if (existing !== null) {
      return {
        permission: {
          id: existing.id,
          code: existing.code,
          description: existing.description,
        },
        created: false,
      };
    }

    if (dryRun) {
      return {
        permission: {
          id: randomUUID(),
          code: input.code,
          description: input.description,
        },
        created: true,
      };
    }

    const createdPermission = await this.repository.createPermission(tx, {
      id: randomUUID(),
      code: input.code,
      description: input.description,
    });
    await this.audit.record(tx, {
      actorUserId: actor,
      actorType: AuditActorType.user,
      action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.permissionCreated,
      entityType: 'Permission',
      entityId: createdPermission.id,
      after: {
        id: createdPermission.id,
        code: createdPermission.code,
        description: createdPermission.description,
      },
    });

    return {
      permission: {
        id: createdPermission.id,
        code: createdPermission.code,
        description: createdPermission.description,
      },
      created: true,
    };
  }

  private async ensureRolePermissionInTransaction(
    tx: Prisma.TransactionClient,
    actor: string,
    input: { roleId: string; permissionId: string },
    dryRun: boolean,
  ): Promise<EnsureRolePermissionResult> {
    const existing = await this.repository.findRolePermission(
      tx,
      input.roleId,
      input.permissionId,
    );
    if (existing !== null) {
      return {
        created: false,
        roleId: input.roleId,
        permissionId: input.permissionId,
      };
    }

    if (dryRun) {
      return {
        created: true,
        roleId: input.roleId,
        permissionId: input.permissionId,
      };
    }

    await this.repository.createRolePermission(tx, {
      roleId: input.roleId,
      permissionId: input.permissionId,
    });
    await this.audit.record(tx, {
      actorUserId: actor,
      actorType: AuditActorType.user,
      action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.rolePermissionMapped,
      entityType: 'RolePermission',
      entityId: null,
      after: {
        roleId: input.roleId,
        permissionId: input.permissionId,
      },
    });

    return {
      created: true,
      roleId: input.roleId,
      permissionId: input.permissionId,
    };
  }
}
