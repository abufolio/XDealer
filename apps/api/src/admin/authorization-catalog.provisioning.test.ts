import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ForbiddenException, UnprocessableEntityException } from '@nestjs/common';

import { AuditActorType } from '../generated/prisma/enums.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthorizationProvider } from '../common/authorization.js';
import type { AdminRepository } from './admin.repository.js';
import { AuthorizationCatalogProvisioningService } from './authorization-catalog.provisioning.js';
import { PROVISIONAL_ADMIN_AUDIT_ACTIONS } from './admin.audit.js';

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
const ROLE_ID = '44444444-4444-4444-8444-444444444444';
const PERMISSION_ID = '55555555-5555-4555-8555-555555555555';

type MockRepository = {
  transaction: ReturnType<typeof vi.fn>;
  findRoleByCode: ReturnType<typeof vi.fn>;
  findPermissionByCode: ReturnType<typeof vi.fn>;
  findRoleById: ReturnType<typeof vi.fn>;
  findPermissionById: ReturnType<typeof vi.fn>;
  findRolePermission: ReturnType<typeof vi.fn>;
  createRole: ReturnType<typeof vi.fn>;
  createPermission: ReturnType<typeof vi.fn>;
  createRolePermission: ReturnType<typeof vi.fn>;
  createUserRole: ReturnType<typeof vi.fn>;
  createUserPermission: ReturnType<typeof vi.fn>;
};

function makeRepository(): MockRepository {
  return {
    transaction: vi.fn(),
    findRoleByCode: vi.fn(),
    findPermissionByCode: vi.fn(),
    findRoleById: vi.fn(),
    findPermissionById: vi.fn(),
    findRolePermission: vi.fn(),
    createRole: vi.fn(),
    createPermission: vi.fn(),
    createRolePermission: vi.fn(),
    createUserRole: vi.fn(),
    createUserPermission: vi.fn(),
  };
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

    expect(repository.transaction).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects provisioning when authorization denies', async () => {
    authorization.authorize.mockReturnValue({ allowed: false });

    await expect(
      service.provisionPlatformCatalogModeratorRole(ACTOR_ID),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(repository.transaction).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('creates the role, permissions and mappings on first run and audits them', async () => {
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
    expect(report.permissions).toHaveLength(3);
    expect(report.permissions.every((item) => item.created)).toBe(true);
    expect(report.mappings).toHaveLength(3);
    expect(report.mappings.every((item) => item.created)).toBe(true);
    expect(repository.createRole).toHaveBeenCalledOnce();
    expect(repository.createPermission).toHaveBeenCalledTimes(3);
    expect(repository.createRolePermission).toHaveBeenCalledTimes(3);
    expect(audit.record).toHaveBeenCalledTimes(7);
    expect(audit.record.mock.calls[0]?.[1]).toMatchObject({
      actorUserId: ACTOR_ID,
      actorType: AuditActorType.user,
      action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.roleCreated,
      entityType: 'Role',
    });
    expect(repository.createUserRole).not.toHaveBeenCalled();
    expect(repository.createUserPermission).not.toHaveBeenCalled();
  });

  it('is idempotent on a second run and performs no writes or audit', async () => {
    repository.findRoleByCode.mockResolvedValue({
      id: ROLE_ID,
      code: 'catalog_moderator',
      name: 'Platform Catalog Moderator',
      scope: 'platform',
    });
    repository.findPermissionByCode.mockResolvedValue({
      id: PERMISSION_ID,
      code: 'catalog:create',
      description: 'Create product catalog entries',
    });
    repository.findRolePermission.mockResolvedValue({
      roleId: ROLE_ID,
      permissionId: PERMISSION_ID,
    });

    const report = await service.provisionPlatformCatalogModeratorRole(ACTOR_ID);

    expect(report.role.created).toBe(false);
    expect(report.permissions.every((item) => !item.created)).toBe(true);
    expect(report.mappings.every((item) => !item.created)).toBe(true);
    expect(repository.createRole).not.toHaveBeenCalled();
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
      code: 'catalog:create',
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
    repository.transaction.mockImplementation(async (operation) => operation(tx));

    await expect(
      service.ensureRole(ACTOR_ID, {
        code: 'catalog_moderator',
        name: 'Platform Catalog Moderator',
        scope: 'platform',
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });
});
