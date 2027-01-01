import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ForbiddenException, UnprocessableEntityException } from '@nestjs/common';

import { AUTHORIZATION_CATALOG } from '@xdealer/shared';

import { AuditActorType } from '../generated/prisma/enums.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthorizationProvider } from '../common/authorization.js';
import type { AdminRepository } from './admin.repository.js';
import { AuthorizationCatalogProvisioningService } from './authorization-catalog.provisioning.js';
import { PROVISIONAL_ADMIN_AUDIT_ACTIONS } from './admin.audit.js';

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
const ROLE_ID = '44444444-4444-4444-8444-444444444444';
const PERMISSION_ID = '55555555-5555-4555-8555-555555555555';
const CATALOG_MODERATOR_PERMISSIONS = [
  'catalog:read',
  'catalog:create',
  'catalog:update',
  'catalog:archive',
] as const;

type MockRepository = {
  transaction: ReturnType<typeof vi.fn>;
  lockCatalogProvisioning: ReturnType<typeof vi.fn>;
  findRoleByCode: ReturnType<typeof vi.fn>;
  findPermissionByCode: ReturnType<typeof vi.fn>;
  findRoleById: ReturnType<typeof vi.fn>;
  findPermissionById: ReturnType<typeof vi.fn>;
  findRolePermission: ReturnType<typeof vi.fn>;
  findRolePermissionCodes: ReturnType<typeof vi.fn>;
  createRole: ReturnType<typeof vi.fn>;
  createPermission: ReturnType<typeof vi.fn>;
  createRolePermission: ReturnType<typeof vi.fn>;
  createUserRole: ReturnType<typeof vi.fn>;
  createUserPermission: ReturnType<typeof vi.fn>;
};

function makeRepository(): MockRepository {
  return {
    transaction: vi.fn(),
    lockCatalogProvisioning: vi.fn().mockResolvedValue(undefined),
    findRoleByCode: vi.fn(),
    findPermissionByCode: vi.fn(),
    findRoleById: vi.fn(),
    findPermissionById: vi.fn(),
    findRolePermission: vi.fn(),
    findRolePermissionCodes: vi.fn().mockResolvedValue([]),
    createRole: vi.fn(),
    createPermission: vi.fn(),
    createRolePermission: vi.fn(),
    createUserRole: vi.fn(),
    createUserPermission: vi.fn(),
  };
}

function makeStatefulCatalog(repository: MockRepository) {
  const roles = new Map<string, { id: string; code: string; name: string; scope: string }>();
  const permissions = new Map<string, { id: string; code: string; description: string | null }>();
  const mappings = new Set<string>();

  repository.findRoleByCode.mockImplementation(async (_tx, code) => roles.get(code) ?? null);
  repository.createRole.mockImplementation(async (_tx, data) => {
    const role = {
      id: data.id,
      code: data.code,
      name: data.name,
      scope: data.scope,
    };
    roles.set(data.code, role);
    return role;
  });
  repository.findPermissionByCode.mockImplementation(
    async (_tx, code) => permissions.get(code) ?? null,
  );
  repository.createPermission.mockImplementation(async (_tx, data) => {
    const permission = {
      id: data.id,
      code: data.code,
      description: data.description ?? null,
    };
    permissions.set(data.code, permission);
    return permission;
  });
  repository.findRolePermission.mockImplementation(async (_tx, roleId, permissionId) =>
    mappings.has(`${roleId}:${permissionId}`) ? { roleId, permissionId } : null,
  );
  repository.createRolePermission.mockImplementation(async (_tx, data) => {
    mappings.add(`${data.roleId}:${data.permissionId}`);
    return data;
  });
  repository.findRolePermissionCodes.mockImplementation(async (_tx, roleId) =>
    [...permissions.values()]
      .filter((permission) => mappings.has(`${roleId}:${permission.id}`))
      .map((permission) => permission.code),
  );

  return { roles, permissions, mappings };
}

describe('AuthorizationCatalogProvisioningService', () => {
  let repository: MockRepository;
  let audit: { record: ReturnType<typeof vi.fn> };
  let authorization: { authorize: ReturnType<typeof vi.fn> };
  let tx: { marker: string };
  let service: AuthorizationCatalogProvisioningService;

  beforeEach(() => {
    repository = makeRepository();
    audit = { record: vi.fn().mockResolvedValue({}) };
    authorization = { authorize: vi.fn().mockReturnValue({ allowed: true }) };
    tx = { marker: 'tx' };
    repository.transaction.mockImplementation(async (operation) => operation(tx));
    service = new AuthorizationCatalogProvisioningService(
      repository as unknown as AdminRepository,
      audit as unknown as AuditService,
      authorization as unknown as AuthorizationProvider,
    );
  });

  it('rejects provisioning without an authorization provider', async () => {
    const closed = new AuthorizationCatalogProvisioningService(
      repository as unknown as AdminRepository,
      audit as unknown as AuditService,
    );

    await expect(
      closed.provisionPlatformCatalogModeratorRole(ACTOR_ID),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(closed.provisionSystemCatalog(ACTOR_ID)).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    expect(repository.transaction).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects provisioning when authorization denies', async () => {
    authorization.authorize.mockReturnValue({ allowed: false });

    await expect(
      service.provisionPlatformCatalogModeratorRole(ACTOR_ID),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.provisionSystemCatalog(ACTOR_ID)).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    expect(repository.transaction).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('creates the catalog moderator role, permissions and mappings on first run and audits them', async () => {
    repository.findRoleByCode.mockResolvedValue(null);
    repository.findPermissionByCode.mockResolvedValue(null);
    repository.findRolePermission.mockResolvedValue(null);
    repository.createRole.mockResolvedValue({
      id: ROLE_ID,
      code: 'catalog_moderator',
      name: 'Platform Catalog Moderator',
      scope: 'platform',
    });
    repository.createPermission.mockImplementation(async (_tx, data) => ({
      id: `${data.code}-id`,
      code: data.code,
      description: data.description,
    }));
    repository.createRolePermission.mockResolvedValue({});

    const report = await service.provisionPlatformCatalogModeratorRole(ACTOR_ID);

    expect(report.dryRun).toBe(false);
    expect(report.role.created).toBe(true);
    expect(report.permissions.map((item) => item.code)).toEqual(CATALOG_MODERATOR_PERMISSIONS);
    expect(report.permissions.every((item) => item.created)).toBe(true);
    expect(report.mappings).toHaveLength(4);
    expect(report.mappings.every((item) => item.created)).toBe(true);
    expect(repository.lockCatalogProvisioning).toHaveBeenCalledWith(tx);
    expect(repository.createRole).toHaveBeenCalledOnce();
    expect(repository.createPermission).toHaveBeenCalledTimes(4);
    expect(repository.createRolePermission).toHaveBeenCalledTimes(4);
    expect(audit.record).toHaveBeenCalledTimes(9);
    expect(audit.record.mock.calls[0]?.[1]).toMatchObject({
      actorUserId: ACTOR_ID,
      actorType: AuditActorType.user,
      action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.roleCreated,
      entityType: 'Role',
    });
    expect(repository.createUserRole).not.toHaveBeenCalled();
    expect(repository.createUserPermission).not.toHaveBeenCalled();
  });

  it('is idempotent on a second catalog moderator run and performs no writes or audit', async () => {
    repository.findRoleByCode.mockResolvedValue({
      id: ROLE_ID,
      code: 'catalog_moderator',
      name: 'Platform Catalog Moderator',
      scope: 'platform',
    });
    repository.findPermissionByCode.mockResolvedValue({
      id: PERMISSION_ID,
      code: 'catalog:read',
      description: 'View products, offers and prices',
    });
    repository.findRolePermission.mockResolvedValue({
      roleId: ROLE_ID,
      permissionId: PERMISSION_ID,
    });
    repository.findRolePermissionCodes.mockResolvedValue([...CATALOG_MODERATOR_PERMISSIONS]);

    const report = await service.provisionPlatformCatalogModeratorRole(ACTOR_ID);

    expect(report.role.created).toBe(false);
    expect(report.permissions.every((item) => !item.created)).toBe(true);
    expect(report.mappings.every((item) => !item.created)).toBe(true);
    expect(repository.createRole).not.toHaveBeenCalled();
    expect(repository.createPermission).not.toHaveBeenCalled();
    expect(repository.createRolePermission).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('reconciles existing super_admin and dealer_moderator roles that lack the approved dealer mappings', async () => {
    const state = makeStatefulCatalog(repository);
    const superAdminId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const dealerModeratorId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const roleManageId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const settingsManageId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const dealerModerateId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

    state.roles.set('super_admin', {
      id: superAdminId,
      code: 'super_admin',
      name: 'Super Admin',
      scope: 'platform',
    });
    state.roles.set('dealer_moderator', {
      id: dealerModeratorId,
      code: 'dealer_moderator',
      name: 'Platform Dealer Moderator',
      scope: 'platform',
    });
    state.permissions.set('role:manage', {
      id: roleManageId,
      code: 'role:manage',
      description: 'Manage roles and permissions',
    });
    state.permissions.set('settings:manage', {
      id: settingsManageId,
      code: 'settings:manage',
      description: 'Manage system settings',
    });
    state.permissions.set('dealer:moderate', {
      id: dealerModerateId,
      code: 'dealer:moderate',
      description: 'Approve, reject, suspend, restore, and reconsider dealer companies',
    });
    state.mappings.add(`${superAdminId}:${roleManageId}`);
    state.mappings.add(`${superAdminId}:${settingsManageId}`);
    state.mappings.add(`${dealerModeratorId}:${dealerModerateId}`);

    const report = await service.provisionSystemCatalog(ACTOR_ID);

    const dealerReadPermission = state.permissions.get('dealer:read');
    expect(dealerReadPermission).toBeDefined();
    expect(report.permissions.find((item) => item.code === 'dealer:read')?.created).toBe(true);
    expect(report.mappings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          roleId: superAdminId,
          permissionId: dealerReadPermission?.id,
          permissionCode: 'dealer:read',
          created: true,
        }),
        expect.objectContaining({
          roleId: superAdminId,
          permissionId: dealerModerateId,
          permissionCode: 'dealer:moderate',
          created: true,
        }),
        expect.objectContaining({
          roleId: dealerModeratorId,
          permissionId: dealerReadPermission?.id,
          permissionCode: 'dealer:read',
          created: true,
        }),
        expect.objectContaining({
          roleId: dealerModeratorId,
          permissionId: dealerModerateId,
          permissionCode: 'dealer:moderate',
          created: false,
        }),
      ]),
    );
    expect(state.mappings.has(`${superAdminId}:${roleManageId}`)).toBe(true);
    expect(state.mappings.has(`${superAdminId}:${settingsManageId}`)).toBe(true);
    expect(
      [...state.permissions.values()]
        .filter((permission) => state.mappings.has(`${superAdminId}:${permission.id}`))
        .map((permission) => permission.code)
        .sort(),
    ).toEqual(['dealer:moderate', 'dealer:read', 'role:manage', 'settings:manage']);
    expect(
      [...state.permissions.values()]
        .filter((permission) => state.mappings.has(`${dealerModeratorId}:${permission.id}`))
        .map((permission) => permission.code)
        .sort(),
    ).toEqual(['dealer:moderate', 'dealer:read']);

    repository.createRole.mockClear();
    repository.createPermission.mockClear();
    repository.createRolePermission.mockClear();
    audit.record.mockClear();

    const second = await service.provisionSystemCatalog(ACTOR_ID);
    expect(second.roles.every((role) => !role.created)).toBe(true);
    expect(second.permissions.every((permission) => !permission.created)).toBe(true);
    expect(second.mappings.every((mapping) => !mapping.created)).toBe(true);
    expect(repository.createRole).not.toHaveBeenCalled();
    expect(repository.createPermission).not.toHaveBeenCalled();
    expect(repository.createRolePermission).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects unexpected extra permissions on a system role', async () => {
    repository.findRoleByCode.mockResolvedValue({
      id: ROLE_ID,
      code: 'catalog_moderator',
      name: 'Platform Catalog Moderator',
      scope: 'platform',
    });
    repository.findRolePermissionCodes.mockResolvedValue([
      ...CATALOG_MODERATOR_PERMISSIONS,
      'role:manage',
    ]);

    await expect(
      service.provisionPlatformCatalogModeratorRole(ACTOR_ID),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(repository.createPermission).not.toHaveBeenCalled();
    expect(repository.createRolePermission).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('dry run reports creates without writing or auditing', async () => {
    repository.findRoleByCode.mockResolvedValue(null);
    repository.findPermissionByCode.mockResolvedValue(null);
    repository.findRolePermission.mockResolvedValue(null);

    const report = await service.provisionPlatformCatalogModeratorRole(ACTOR_ID, {
      dryRun: true,
    });

    expect(report.dryRun).toBe(true);
    expect(report.role.created).toBe(true);
    expect(report.permissions.every((item) => item.created)).toBe(true);
    expect(report.mappings.every((item) => item.created)).toBe(true);
    expect(repository.createRole).not.toHaveBeenCalled();
    expect(repository.createPermission).not.toHaveBeenCalled();
    expect(repository.createRolePermission).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('propagates audit failure so the transaction can roll back', async () => {
    repository.findRoleByCode.mockResolvedValue(null);
    repository.findPermissionByCode.mockResolvedValue(null);
    repository.findRolePermission.mockResolvedValue(null);
    repository.createRole.mockResolvedValue({
      id: ROLE_ID,
      code: 'catalog_moderator',
      name: 'Platform Catalog Moderator',
      scope: 'platform',
    });
    repository.createPermission.mockResolvedValue({
      id: PERMISSION_ID,
      code: 'catalog:read',
      description: null,
    });
    audit.record.mockRejectedValue(new Error('audit insert failed'));

    await expect(
      service.provisionPlatformCatalogModeratorRole(ACTOR_ID),
    ).rejects.toThrow('audit insert failed');

    expect(repository.transaction).toHaveBeenCalledOnce();
  });

  it('rejects a role whose existing scope differs from the requested scope', async () => {
    repository.findRoleByCode.mockResolvedValue({
      id: ROLE_ID,
      code: 'catalog_moderator',
      name: 'Platform Catalog Moderator',
      scope: 'company',
    });

    await expect(
      service.ensureRole(ACTOR_ID, {
        code: 'catalog_moderator',
        name: 'Platform Catalog Moderator',
        scope: 'platform',
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('rejects a role whose existing name differs from the approved name', async () => {
    repository.findRoleByCode.mockResolvedValue({
      id: ROLE_ID,
      code: 'catalog_moderator',
      name: 'Unexpected Name',
      scope: 'platform',
    });

    await expect(
      service.ensureRole(ACTOR_ID, {
        code: 'catalog_moderator',
        name: 'Platform Catalog Moderator',
        scope: 'platform',
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(repository.createRole).not.toHaveBeenCalled();
  });

  it('provisions the full canonical catalog idempotently without assigning any user', async () => {
    const state = makeStatefulCatalog(repository);

    const first = await service.provisionSystemCatalog(ACTOR_ID);

    const roleCount = AUTHORIZATION_CATALOG.roles.length;
    const permissionCount = AUTHORIZATION_CATALOG.permissions.length;
    const mappingCount = AUTHORIZATION_CATALOG.roles.reduce(
      (total, role) => total + role.permissions.length,
      0,
    );
    expect(first.dryRun).toBe(false);
    expect(first.roles.map((item) => item.code)).toEqual(
      AUTHORIZATION_CATALOG.roles.map((role) => role.code),
    );
    expect(first.roles.every((item) => item.created)).toBe(true);
    expect(first.permissions).toHaveLength(permissionCount);
    expect(first.permissions.every((item) => item.created)).toBe(true);
    expect(first.mappings).toHaveLength(mappingCount);
    expect(first.mappings.every((item) => item.created)).toBe(true);
    expect(state.roles.size).toBe(roleCount);
    expect(state.permissions.size).toBe(permissionCount);
    expect(state.mappings.size).toBe(mappingCount);
    expect(audit.record).toHaveBeenCalledTimes(roleCount + permissionCount + mappingCount);
    expect(repository.lockCatalogProvisioning).toHaveBeenCalledWith(tx);
    expect(repository.createUserRole).not.toHaveBeenCalled();
    expect(repository.createUserPermission).not.toHaveBeenCalled();

    repository.createRole.mockClear();
    repository.createPermission.mockClear();
    repository.createRolePermission.mockClear();
    audit.record.mockClear();

    const second = await service.provisionSystemCatalog(ACTOR_ID);

    expect(second.roles.every((item) => !item.created)).toBe(true);
    expect(second.permissions.every((item) => !item.created)).toBe(true);
    expect(second.mappings.every((item) => !item.created)).toBe(true);
    expect(repository.createRole).not.toHaveBeenCalled();
    expect(repository.createPermission).not.toHaveBeenCalled();
    expect(repository.createRolePermission).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(repository.createUserRole).not.toHaveBeenCalled();
    expect(repository.createUserPermission).not.toHaveBeenCalled();
    expect(state.roles.size).toBe(roleCount);
    expect(state.permissions.size).toBe(permissionCount);
    expect(state.mappings.size).toBe(mappingCount);
  });

  it('rejects a full catalog run when an existing managed role has an extra permission', async () => {
    const state = makeStatefulCatalog(repository);
    const dealerOwner = AUTHORIZATION_CATALOG.roles.find((role) => role.code === 'dealer_owner');
    if (dealerOwner === undefined) {
      throw new Error('dealer_owner catalog definition is required.');
    }
    const roleId = ROLE_ID;
    const extraPermissionId = '66666666-6666-4666-8666-666666666666';
    state.roles.set('dealer_owner', {
      id: roleId,
      code: 'dealer_owner',
      name: 'Dealer Owner',
      scope: 'company',
    });
    state.permissions.set('role:manage', {
      id: extraPermissionId,
      code: 'role:manage',
      description: 'Manage roles and permissions',
    });
    state.mappings.add(`${roleId}:${extraPermissionId}`);

    await expect(service.provisionSystemCatalog(ACTOR_ID)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(repository.createUserRole).not.toHaveBeenCalled();
    expect(repository.createUserPermission).not.toHaveBeenCalled();
  });
});
