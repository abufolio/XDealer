import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConflictException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';

import { AuditActorType } from '../generated/prisma/enums.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AdminRepository } from './admin.repository.js';
import { PlatformOperatorBootstrapService } from './platform-operator.bootstrap.js';
import { PROVISIONAL_ADMIN_AUDIT_ACTIONS } from './admin.audit.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ROLE_ID = '44444444-4444-4444-8444-444444444444';
const PERMISSION_ID = '55555555-5555-4555-8555-555555555555';

type MockRepository = {
  transaction: ReturnType<typeof vi.fn>;
  lockBootstrapAuthority: ReturnType<typeof vi.fn>;
  hasActivePlatformRoleManageAuthority: ReturnType<typeof vi.fn>;
  findUserById: ReturnType<typeof vi.fn>;
  findRoleByCode: ReturnType<typeof vi.fn>;
  createRole: ReturnType<typeof vi.fn>;
  findPermissionByCode: ReturnType<typeof vi.fn>;
  createPermission: ReturnType<typeof vi.fn>;
  findRolePermission: ReturnType<typeof vi.fn>;
  createRolePermission: ReturnType<typeof vi.fn>;
  findUserRole: ReturnType<typeof vi.fn>;
  createUserRole: ReturnType<typeof vi.fn>;
};

function makeRepository(): MockRepository {
  return {
    transaction: vi.fn(),
    lockBootstrapAuthority: vi.fn().mockResolvedValue(undefined),
    hasActivePlatformRoleManageAuthority: vi.fn().mockResolvedValue(false),
    findUserById: vi.fn().mockResolvedValue({ id: USER_ID, status: 'active', deletedAt: null }),
    findRoleByCode: vi.fn().mockResolvedValue(null),
    createRole: vi.fn().mockResolvedValue({ id: ROLE_ID, code: 'super_admin', name: 'Super Admin', scope: 'platform' }),
    findPermissionByCode: vi.fn().mockResolvedValue(null),
    createPermission: vi.fn().mockImplementation(async (_tx, data) => ({ id: `${data.code}-id`, code: data.code, description: data.description })),
    findRolePermission: vi.fn().mockResolvedValue(null),
    createRolePermission: vi.fn().mockResolvedValue({}),
    findUserRole: vi.fn().mockResolvedValue(null),
    createUserRole: vi.fn().mockResolvedValue({ id: '77777777-7777-4777-8777-777777777777' }),
  };
}

describe('PlatformOperatorBootstrapService', () => {
  let repository: MockRepository;
  let audit: { record: ReturnType<typeof vi.fn> };
  let tx: { marker: string };
  let service: PlatformOperatorBootstrapService;

  beforeEach(() => {
    repository = makeRepository();
    audit = { record: vi.fn().mockResolvedValue({}) };
    tx = { marker: 'tx' };
    repository.transaction.mockImplementation(async (operation) => operation(tx));
    service = new PlatformOperatorBootstrapService(
      repository as unknown as AdminRepository,
      audit as unknown as AuditService,
    );
  });

  it('bootstraps the first Super Admin with system audit attribution', async () => {
    const report = await service.bootstrapFirstSuperAdmin(USER_ID);

    expect(report.userId).toBe(USER_ID);
    expect(report.roleAssigned).toBe(true);
    expect(repository.lockBootstrapAuthority).toHaveBeenCalledWith(tx);
    expect(repository.createUserRole).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ userId: USER_ID, grantedBy: null, revokedAt: null }),
    );
    expect(audit.record).toHaveBeenCalled();
    const auditCalls = audit.record.mock.calls.map((call) => call[1]);
    expect(auditCalls.every((call) => call.actorType === AuditActorType.system)).toBe(true);
    expect(auditCalls.every((call) => call.actorUserId === undefined)).toBe(true);
    expect(auditCalls.some((call) => call.action === PROVISIONAL_ADMIN_AUDIT_ACTIONS.platformRoleGranted)).toBe(true);
  });

  it('rejects bootstrap when an active role:manage authority already exists', async () => {
    repository.hasActivePlatformRoleManageAuthority.mockResolvedValue(true);

    await expect(service.bootstrapFirstSuperAdmin(USER_ID)).rejects.toBeInstanceOf(ConflictException);

    expect(repository.findUserById).not.toHaveBeenCalled();
    expect(repository.createUserRole).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects a nonexistent target user', async () => {
    repository.findUserById.mockResolvedValue(null);

    await expect(service.bootstrapFirstSuperAdmin(USER_ID)).rejects.toBeInstanceOf(NotFoundException);

    expect(repository.createUserRole).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects an inactive target user', async () => {
    repository.findUserById.mockResolvedValue({ id: USER_ID, status: 'inactive', deletedAt: null });

    await expect(service.bootstrapFirstSuperAdmin(USER_ID)).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(repository.createUserRole).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects a deleted target user', async () => {
    repository.findUserById.mockResolvedValue({ id: USER_ID, status: 'active', deletedAt: new Date() });

    await expect(service.bootstrapFirstSuperAdmin(USER_ID)).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(repository.createUserRole).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rolls back when audit fails', async () => {
    audit.record.mockRejectedValue(new Error('audit insert failed'));

    await expect(service.bootstrapFirstSuperAdmin(USER_ID)).rejects.toThrow('audit insert failed');

    expect(repository.transaction).toHaveBeenCalledOnce();
  });

  it('does not assign a role to any other user', async () => {
    await service.bootstrapFirstSuperAdmin(USER_ID);

    expect(repository.createUserRole).toHaveBeenCalledOnce();
    expect(repository.createUserRole.mock.calls[0]?.[1]).toMatchObject({ userId: USER_ID });
  });

  it('is idempotent only as a safe refusal on a second run', async () => {
    repository.hasActivePlatformRoleManageAuthority
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    await service.bootstrapFirstSuperAdmin(USER_ID);
    await expect(service.bootstrapFirstSuperAdmin(USER_ID)).rejects.toBeInstanceOf(ConflictException);
  });
});
