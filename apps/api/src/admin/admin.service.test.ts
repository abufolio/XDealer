import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { AuditActorType } from '../generated/prisma/enums.js';
import { Prisma } from '../generated/prisma/client.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthorizationProvider } from '../common/authorization.js';
import { AdminMembershipGrantCleanup } from './admin.membership-grant-cleanup.js';
import type { AdminRepository } from './admin.repository.js';
import { AdminService } from './admin.service.js';
import { PROVISIONAL_ADMIN_AUDIT_ACTIONS } from './admin.audit.js';

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const COMPANY_ID = '33333333-3333-4333-8333-333333333333';
const ROLE_ID = '44444444-4444-4444-8444-444444444444';
const PERMISSION_ID = '55555555-5555-4555-8555-555555555555';
const GRANT_ID = '66666666-6666-4666-8666-666666666666';
const ROLE_ASSIGNMENT_ID = '77777777-7777-4777-8777-777777777777';
const FUTURE = new Date('2099-01-01T00:00:00.000Z');
const PAST = new Date('2020-01-01T00:00:00.000Z');
const NOW = new Date('2026-12-20T00:00:00.000Z');

type MockRepository = {
  transaction: ReturnType<typeof vi.fn>;
  findRoleById: ReturnType<typeof vi.fn>;
  findPermissionById: ReturnType<typeof vi.fn>;
  findUserById: ReturnType<typeof vi.fn>;
  findUserPermissionById: ReturnType<typeof vi.fn>;
  lockMembership: ReturnType<typeof vi.fn>;
  lockActivePlatformRole: ReturnType<typeof vi.fn>;
  lockActiveUserPermissionForTuple: ReturnType<typeof vi.fn>;
  lockActiveUserPermissionById: ReturnType<typeof vi.fn>;
  currentDatabaseTime: ReturnType<typeof vi.fn>;
  findActiveCompanyScopedGrantIds: ReturnType<typeof vi.fn>;
  lockUserPermissionById: ReturnType<typeof vi.fn>;
  createUserRole: ReturnType<typeof vi.fn>;
  updateUserRole: ReturnType<typeof vi.fn>;
  createUserPermission: ReturnType<typeof vi.fn>;
  updateUserPermission: ReturnType<typeof vi.fn>;
};

function makeRepository(): MockRepository {
  return {
    transaction: vi.fn(),
    findRoleById: vi.fn(),
    findPermissionById: vi.fn(),
    findUserById: vi.fn().mockResolvedValue({ id: USER_ID, status: 'active', deletedAt: null }),
    findUserPermissionById: vi.fn(),
    lockMembership: vi.fn(),
    lockActivePlatformRole: vi.fn(),
    lockActiveUserPermissionForTuple: vi.fn(),
    lockActiveUserPermissionById: vi.fn(),
    currentDatabaseTime: vi.fn().mockResolvedValue(NOW),
    findActiveCompanyScopedGrantIds: vi.fn(),
    lockUserPermissionById: vi.fn(),
    createUserRole: vi.fn(),
    updateUserRole: vi.fn(),
    createUserPermission: vi.fn(),
    updateUserPermission: vi.fn(),
  };
}

function makeRoleRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: ROLE_ASSIGNMENT_ID,
    userId: USER_ID,
    roleId: ROLE_ID,
    grantedBy: ACTOR_ID,
    revokedAt: null,
    revokedBy: null,
    createdAt: NOW,
    ...overrides,
  };
}

function makeGrantRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: GRANT_ID,
    userId: USER_ID,
    permissionId: PERMISSION_ID,
    companyId: null,
    grantedBy: ACTOR_ID,
    reason: 'monthly support exception',
    expiresAt: FUTURE,
    revokedAt: null,
    revokedBy: null,
    createdAt: NOW,
    ...overrides,
  };
}

function uniqueError(constraint?: string): Prisma.PrismaClientKnownRequestError {
  const params: { code: string; clientVersion: string; meta?: Record<string, unknown> } = {
    code: 'P2002',
    clientVersion: '7.10.1',
  };
  if (constraint !== undefined) {
    params.meta = { constraint };
  }
  return new Prisma.PrismaClientKnownRequestError('unique', params);
}

function uniqueErrorWithMeta(meta: Record<string, unknown>): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('unique', {
    code: 'P2002',
    clientVersion: '7.10.1',
    meta,
  });
}

describe('AdminService', () => {
  let repository: MockRepository;
  let audit: { record: ReturnType<typeof vi.fn> };
  let authorization: { authorize: ReturnType<typeof vi.fn> };
  let tx: { marker: string; $transaction: ReturnType<typeof vi.fn> };
  let service: AdminService;
  let cleanupService: AdminMembershipGrantCleanup;

  beforeEach(() => {
    repository = makeRepository();
    audit = { record: vi.fn().mockResolvedValue({}) };
    authorization = { authorize: vi.fn().mockReturnValue({ allowed: true }) };
    tx = { marker: 'caller-transaction', $transaction: vi.fn() };
    repository.transaction.mockImplementation(
      async (operation: (client: unknown) => Promise<unknown>) => operation(tx),
    );
    service = new AdminService(
      repository as unknown as AdminRepository,
      audit as unknown as AuditService,
      authorization as unknown as AuthorizationProvider,
    );
    cleanupService = new AdminMembershipGrantCleanup(
      repository as unknown as AdminRepository,
      audit as unknown as AuditService,
    );
  });

  describe('platform role lifecycle', () => {
    it('grants a platform role and audits with the exact transaction client', async () => {
      const created = makeRoleRow();
      repository.findRoleById.mockResolvedValue({ id: ROLE_ID, scope: 'platform' });
      repository.lockActivePlatformRole.mockResolvedValue(null);
      repository.createUserRole.mockResolvedValue(created);

      const result = await service.grantPlatformRole(ACTOR_ID, {
        userId: USER_ID,
        roleId: ROLE_ID,
      });

      expect(result).toBe(created);
      expect(repository.transaction).toHaveBeenCalledOnce();
      expect(repository.lockActivePlatformRole).toHaveBeenCalledWith(tx, USER_ID, ROLE_ID);
      expect(repository.createUserRole).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          userId: USER_ID,
          roleId: ROLE_ID,
          grantedBy: ACTOR_ID,
          revokedAt: null,
          revokedBy: null,
        }),
      );
      const data = repository.createUserRole.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(data['id']).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorUserId: ACTOR_ID,
          actorType: AuditActorType.user,
          action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.platformRoleGranted,
          entityType: 'UserRole',
          entityId: ROLE_ASSIGNMENT_ID,
          after: expect.objectContaining({ userId: USER_ID, roleId: ROLE_ID }),
        }),
      );
      expect(tx.$transaction).not.toHaveBeenCalled();
    });

    it('rejects a non-platform role scope', async () => {
      repository.findRoleById.mockResolvedValue({ id: ROLE_ID, scope: 'company' });

      await expect(
        service.grantPlatformRole(ACTOR_ID, { userId: USER_ID, roleId: ROLE_ID }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(repository.lockActivePlatformRole).not.toHaveBeenCalled();
      expect(repository.createUserRole).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('rejects an unknown role', async () => {
      repository.findRoleById.mockResolvedValue(null);

      await expect(
        service.grantPlatformRole(ACTOR_ID, { userId: USER_ID, roleId: ROLE_ID }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(repository.createUserRole).not.toHaveBeenCalled();
    });

    it('rejects an inactive target user before mutation', async () => {
      repository.findUserById.mockResolvedValue({
        id: USER_ID,
        status: 'inactive',
        deletedAt: null,
      });

      await expect(
        service.grantPlatformRole(ACTOR_ID, { userId: USER_ID, roleId: ROLE_ID }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(repository.findRoleById).not.toHaveBeenCalled();
      expect(repository.createUserRole).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('returns an existing active assignment without a write or audit', async () => {
      const existing = makeRoleRow();
      repository.findRoleById.mockResolvedValue({ id: ROLE_ID, scope: 'platform' });
      repository.lockActivePlatformRole.mockResolvedValue(existing);

      const result = await service.grantPlatformRole(ACTOR_ID, {
        userId: USER_ID,
        roleId: ROLE_ID,
      });

      expect(result).toBe(existing);
      expect(repository.createUserRole).not.toHaveBeenCalled();
      expect(repository.updateUserRole).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('inserts a new row when only historical revoked assignments exist', async () => {
      const created = makeRoleRow();
      repository.findRoleById.mockResolvedValue({ id: ROLE_ID, scope: 'platform' });
      repository.lockActivePlatformRole.mockResolvedValue(null);
      repository.createUserRole.mockResolvedValue(created);

      await service.grantPlatformRole(ACTOR_ID, { userId: USER_ID, roleId: ROLE_ID });

      expect(repository.lockActivePlatformRole).toHaveBeenCalledWith(tx, USER_ID, ROLE_ID);
      expect(repository.createUserRole).toHaveBeenCalledOnce();
      expect(repository.updateUserRole).not.toHaveBeenCalled();
    });

    it('retries an active unique conflict once in a fresh transaction and re-reads state', async () => {
      const existing = makeRoleRow();
      const tx2 = { marker: 'second-transaction', $transaction: vi.fn() };
      let attempt = 0;
      repository.transaction.mockImplementation(
        async (operation: (client: unknown) => Promise<unknown>) =>
          operation(attempt++ === 0 ? tx : tx2),
      );
      repository.findRoleById.mockResolvedValue({ id: ROLE_ID, scope: 'platform' });
      repository.lockActivePlatformRole
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(existing);
      repository.createUserRole.mockRejectedValueOnce(
        uniqueError('user_roles_active_unique'),
      );

      const result = await service.grantPlatformRole(ACTOR_ID, {
        userId: USER_ID,
        roleId: ROLE_ID,
      });

      expect(result).toBe(existing);
      expect(repository.transaction).toHaveBeenCalledTimes(2);
      expect(repository.findRoleById.mock.calls.map((call) => call[0])).toEqual([tx, tx2]);
      expect(repository.lockActivePlatformRole.mock.calls.map((call) => call[0])).toEqual([
        tx,
        tx2,
      ]);
      expect(repository.createUserRole).toHaveBeenCalledOnce();
      expect(repository.createUserRole.mock.calls[0]?.[0]).toBe(tx);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('retries when the Prisma pg adapter reports the index under driverAdapterError', async () => {
      const existing = makeRoleRow();
      const tx2 = { marker: 'second-transaction', $transaction: vi.fn() };
      let attempt = 0;
      repository.transaction.mockImplementation(
        async (operation: (client: unknown) => Promise<unknown>) =>
          operation(attempt++ === 0 ? tx : tx2),
      );
      repository.findRoleById.mockResolvedValue({ id: ROLE_ID, scope: 'platform' });
      repository.lockActivePlatformRole
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(existing);
      repository.createUserRole.mockRejectedValueOnce(
        uniqueErrorWithMeta({
          driverAdapterError: {
            name: 'DriverAdapterError',
            cause: {
              originalCode: '23505',
              kind: 'UniqueConstraintViolation',
              constraint: { index: 'user_roles_active_unique' },
              table: 'user_roles',
            },
          },
          modelName: 'UserRole',
        }),
      );

      const result = await service.grantPlatformRole(ACTOR_ID, {
        userId: USER_ID,
        roleId: ROLE_ID,
      });

      expect(result).toBe(existing);
      expect(repository.transaction).toHaveBeenCalledTimes(2);
      expect(repository.findRoleById.mock.calls.map((call) => call[0])).toEqual([tx, tx2]);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('returns a deterministic conflict after one retry when the named conflict persists', async () => {
      repository.findRoleById.mockResolvedValue({ id: ROLE_ID, scope: 'platform' });
      repository.lockActivePlatformRole.mockResolvedValue(null);
      repository.createUserRole.mockRejectedValue(uniqueError('user_roles_active_unique'));

      await expect(
        service.grantPlatformRole(ACTOR_ID, { userId: USER_ID, roleId: ROLE_ID }),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(repository.transaction).toHaveBeenCalledTimes(2);
      expect(repository.createUserRole).toHaveBeenCalledTimes(2);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it.each([
      ['another named index', uniqueError('users_phone_active_unique')],
      ['missing metadata', uniqueError()],
      ['string target column list', uniqueErrorWithMeta({ target: 'user_id, role_id' })],
      ['array target column list', uniqueErrorWithMeta({ target: ['user_id', 'role_id'] })],
      ['unknown constraintName', uniqueErrorWithMeta({ constraintName: 'other_index' })],
      ['unknown index', uniqueErrorWithMeta({ index: 'other_index' })],
      [
        'driver adapter unknown index',
        uniqueErrorWithMeta({
          driverAdapterError: { cause: { constraint: { index: 'other_index' } } },
        }),
      ],
      [
        'driver adapter constraint without index',
        uniqueErrorWithMeta({
          driverAdapterError: { cause: { constraint: { name: 'user_roles_active_unique' } } },
        }),
      ],
    ])('does not retry an unexpected unique violation (%s)', async (_name, error) => {
      repository.findRoleById.mockResolvedValue({ id: ROLE_ID, scope: 'platform' });
      repository.lockActivePlatformRole.mockResolvedValue(null);
      repository.createUserRole.mockRejectedValue(error);

      await expect(
        service.grantPlatformRole(ACTOR_ID, { userId: USER_ID, roleId: ROLE_ID }),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(repository.transaction).toHaveBeenCalledOnce();
      expect(repository.createUserRole).toHaveBeenCalledOnce();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('revokes an active platform role, keeps the row, and audits before/after', async () => {
      const active = makeRoleRow();
      const revoked = makeRoleRow({
        revokedAt: new Date(),
        revokedBy: ACTOR_ID,
      });
      repository.lockActivePlatformRole.mockResolvedValue(active);
      repository.updateUserRole.mockResolvedValue(revoked);

      const result = await service.revokePlatformRole(ACTOR_ID, {
        userId: USER_ID,
        roleId: ROLE_ID,
      });

      expect(result).toBe(revoked);
      expect(repository.updateUserRole).toHaveBeenCalledWith(
        tx,
        ROLE_ASSIGNMENT_ID,
        expect.objectContaining({ revokedBy: ACTOR_ID, revokedAt: expect.any(Date) }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.platformRoleRevoked,
          entityType: 'UserRole',
          entityId: ROLE_ASSIGNMENT_ID,
          before: expect.objectContaining({ revokedAt: null }),
          after: expect.objectContaining({ revokedBy: ACTOR_ID }),
        }),
      );
      expect(tx.$transaction).not.toHaveBeenCalled();
    });

    it('is idempotent when no active platform role exists', async () => {
      repository.lockActivePlatformRole.mockResolvedValue(null);

      await expect(
        service.revokePlatformRole(ACTOR_ID, { userId: USER_ID, roleId: ROLE_ID }),
      ).resolves.toBeNull();

      expect(repository.updateUserRole).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('individual permission lifecycle', () => {
    it('grants a global permission with trimmed reason and audit', async () => {
      const created = makeGrantRow();
      repository.findPermissionById.mockResolvedValue({
        id: PERMISSION_ID,
        code: 'plan:manage',
      });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(null);
      repository.createUserPermission.mockResolvedValue(created);

      const result = await service.grantPermission(ACTOR_ID, {
        userId: USER_ID,
        permissionId: PERMISSION_ID,
        companyId: null,
        reason: '  monthly support exception  ',
        expiresAt: FUTURE,
      });

      expect(result).toBe(created);
      expect(repository.lockMembership).not.toHaveBeenCalled();
      expect(repository.lockActiveUserPermissionForTuple).toHaveBeenCalledWith(
        tx,
        USER_ID,
        PERMISSION_ID,
        null,
      );
      expect(repository.createUserPermission).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          companyId: null,
          grantedBy: ACTOR_ID,
          reason: 'monthly support exception',
          expiresAt: FUTURE,
          revokedAt: null,
          revokedBy: null,
        }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.permissionGranted,
          entityType: 'UserPermission',
          entityId: GRANT_ID,
          companyId: null,
        }),
      );
    });

    it('locks membership FOR SHARE before locking grants for a company-scoped grant', async () => {
      const created = makeGrantRow({ companyId: COMPANY_ID });
      repository.findPermissionById.mockResolvedValue({
        id: PERMISSION_ID,
        code: 'catalog:read',
      });
      repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'active' });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(null);
      repository.createUserPermission.mockResolvedValue(created);

      const result = await service.grantPermission(ACTOR_ID, {
        userId: USER_ID,
        permissionId: PERMISSION_ID,
        companyId: COMPANY_ID,
        reason: 'temporary access',
        expiresAt: FUTURE,
      });

      expect(result).toBe(created);
      expect(repository.lockMembership).toHaveBeenCalledWith(
        tx,
        COMPANY_ID,
        USER_ID,
        'share',
      );
      expect(repository.lockMembership.mock.invocationCallOrder[0]).toBeLessThan(
        repository.lockActiveUserPermissionForTuple.mock.invocationCallOrder[0] ?? 0,
      );
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ companyId: COMPANY_ID }),
      );
    });

    it.each([
      'settings:manage',
      'role:manage',
      'user:manage',
      'plan:manage',
      'analytics:platform',
      'audit:read',
      'dealer:read',
      'dealer:moderate',
    ])('rejects reserved permission %s for a company-scoped grant', async (code) => {
      repository.findPermissionById.mockResolvedValue({ id: PERMISSION_ID, code });

      await expect(
        service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          companyId: COMPANY_ID,
          reason: 'not allowed',
          expiresAt: FUTURE,
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(repository.lockMembership).not.toHaveBeenCalled();
      expect(repository.createUserPermission).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it.each(['dealer:read', 'dealer:moderate'])(
      'allows an authorized global platform grant of %s',
      async (code) => {
      const created = makeGrantRow();
      repository.findPermissionById.mockResolvedValue({ id: PERMISSION_ID, code });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(null);
      repository.createUserPermission.mockResolvedValue(created);

      const result = await service.grantPermission(ACTOR_ID, {
        userId: USER_ID,
        permissionId: PERMISSION_ID,
        companyId: null,
        reason: 'approved platform grant',
        expiresAt: FUTURE,
      });

      expect(result).toBe(created);
      expect(repository.lockMembership).not.toHaveBeenCalled();
      expect(repository.createUserPermission).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ companyId: null, permissionId: PERMISSION_ID }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.permissionGranted,
          entityType: 'UserPermission',
        }),
      );
    });

    it.each([
      ['missing membership', null, 'not called'],
      ['removed membership', { id: 'member-1', status: 'removed' }, 'called'],
      ['inactive membership', { id: 'member-1', status: 'inactive' }, 'called'],
    ] as const)('rejects a company-scoped grant for %s', async (_name, membership, lockCall) => {
      repository.findPermissionById.mockResolvedValue({
        id: PERMISSION_ID,
        code: 'catalog:read',
      });
      repository.lockMembership.mockResolvedValue(membership);

      await expect(
        service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          companyId: COMPANY_ID,
          reason: 'temporary access',
          expiresAt: FUTURE,
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      if (lockCall === 'called') {
        expect(repository.lockMembership).toHaveBeenCalledOnce();
      } else {
        expect(repository.lockMembership).toHaveBeenCalledOnce();
      }
      expect(repository.lockActiveUserPermissionForTuple).not.toHaveBeenCalled();
      expect(repository.createUserPermission).not.toHaveBeenCalled();
    });

    it('rejects an unknown permission', async () => {
      repository.findPermissionById.mockResolvedValue(null);

      await expect(
        service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          reason: 'temporary access',
          expiresAt: FUTURE,
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(repository.createUserPermission).not.toHaveBeenCalled();
    });

    it('forbids a self-grant before opening a transaction', async () => {
      await expect(
        service.grantPermission(ACTOR_ID, {
          userId: ACTOR_ID,
          permissionId: PERMISSION_ID,
          reason: 'self grant',
          expiresAt: FUTURE,
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      await expect(
        service.grantPermission(ACTOR_ID.toUpperCase(), {
          userId: ACTOR_ID,
          permissionId: PERMISSION_ID,
          reason: 'self grant',
          expiresAt: FUTURE,
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(repository.transaction).not.toHaveBeenCalled();
    });

    it.each([
      ['empty reason', { reason: '' }],
      ['whitespace reason', { reason: '   ' }],
      ['reason over 255 characters', { reason: 'r'.repeat(256) }],
      ['missing expiry', { expiresAt: undefined }],
      ['invalid expiry', { expiresAt: new Date('invalid') }],
      ['malformed actor', { actorId: 'actor-1' }],
      ['malformed userId', { userId: 'user-1' }],
      ['malformed permissionId', { permissionId: 'permission-1' }],
      ['malformed companyId', { companyId: 'company-1' }],
    ] as const)('rejects %s before persistence', async (_name, overrides) => {
      const input = {
        userId: USER_ID,
        permissionId: PERMISSION_ID,
        reason: 'valid reason',
        expiresAt: FUTURE,
        ...overrides,
      } as {
        userId: string;
        permissionId: string;
        companyId?: string | null;
        reason: string;
        expiresAt: Date;
      };
      const actor =
        'actorId' in overrides ? (overrides.actorId as unknown as string) : ACTOR_ID;

      await expect(service.grantPermission(actor, input)).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );

      expect(repository.transaction).not.toHaveBeenCalled();
      expect(repository.createUserPermission).not.toHaveBeenCalled();
    });

    it('returns an active, unexpired grant unchanged without a write or audit', async () => {
      const existing = makeGrantRow();
      repository.findPermissionById.mockResolvedValue({
        id: PERMISSION_ID,
        code: 'plan:manage',
      });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(existing);

      const result = await service.grantPermission(ACTOR_ID, {
        userId: USER_ID,
        permissionId: PERMISSION_ID,
        reason: 'same grant',
        expiresAt: FUTURE,
      });

      expect(result).toBe(existing);
      expect(repository.updateUserPermission).not.toHaveBeenCalled();
      expect(repository.createUserPermission).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('revokes an expired active grant and inserts a new row in the same transaction', async () => {
      const expired = makeGrantRow({ expiresAt: PAST });
      const revoked = makeGrantRow({ expiresAt: PAST, revokedAt: NOW, revokedBy: ACTOR_ID });
      const created = makeGrantRow({
        id: '88888888-8888-4888-8888-888888888888',
        reason: 'renewed',
      });
      repository.findPermissionById.mockResolvedValue({
        id: PERMISSION_ID,
        code: 'plan:manage',
      });
      repository.lockActiveUserPermissionForTuple.mockResolvedValueOnce(expired);
      repository.updateUserPermission.mockResolvedValue(revoked);
      repository.createUserPermission.mockResolvedValue(created);

      const result = await service.grantPermission(ACTOR_ID, {
        userId: USER_ID,
        permissionId: PERMISSION_ID,
        reason: ' renewed ',
        expiresAt: FUTURE,
      });

      expect(result).toBe(created);
      expect(repository.updateUserPermission).toHaveBeenCalledWith(
        tx,
        GRANT_ID,
        expect.objectContaining({ revokedBy: ACTOR_ID, revokedAt: expect.any(Date) }),
      );
      expect(repository.createUserPermission).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          reason: 'renewed',
          expiresAt: FUTURE,
          userId: USER_ID,
          permissionId: PERMISSION_ID,
        }),
      );
      expect((repository.createUserPermission.mock.calls[0]?.[1] as { id: string }).id).not.toBe(
        GRANT_ID,
      );
      expect(audit.record).toHaveBeenCalledTimes(2);
      expect(audit.record.mock.calls[0]?.[1]).toMatchObject({
        action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.permissionRevoked,
        entityId: GRANT_ID,
      });
      expect(audit.record.mock.calls[1]?.[1]).toMatchObject({
        action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.permissionGranted,
        entityId: created.id,
      });
      expect(audit.record.mock.calls[0]?.[0]).toBe(tx);
      expect(audit.record.mock.calls[1]?.[0]).toBe(tx);
    });

    it.each([
      ['global', null, 'user_permissions_global_unique'],
      ['company-scoped', COMPANY_ID, 'user_permissions_company_unique'],
    ] as const)(
      'retries a named %s unique conflict once in a fresh transaction and re-reads state',
      async (_scope, companyId, indexName) => {
        const existing = makeGrantRow({ companyId });
        const tx2 = { marker: 'second-transaction', $transaction: vi.fn() };
        const firstTime = new Date('2026-12-20T00:00:02.000Z');
        const secondTime = new Date('2026-12-20T00:00:09.000Z');
        let attempt = 0;
        repository.transaction.mockImplementation(
          async (operation: (client: unknown) => Promise<unknown>) =>
            operation(attempt++ === 0 ? tx : tx2),
        );
        repository.findPermissionById.mockResolvedValue({
          id: PERMISSION_ID,
          code: 'catalog:read',
        });
        repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'active' });
        repository.lockActiveUserPermissionForTuple
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(existing);
        repository.currentDatabaseTime
          .mockResolvedValueOnce(firstTime)
          .mockResolvedValueOnce(secondTime);
        repository.createUserPermission.mockRejectedValueOnce(uniqueError(indexName));

        const result = await service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          companyId,
          reason: 'temporary access',
          expiresAt: FUTURE,
        });

        expect(result).toBe(existing);
        expect(repository.transaction).toHaveBeenCalledTimes(2);
        expect(repository.findPermissionById.mock.calls.map((call) => call[0])).toEqual([tx, tx2]);
        expect(
          repository.lockActiveUserPermissionForTuple.mock.calls.map((call) => call[0]),
        ).toEqual([tx, tx2]);
        expect(repository.lockMembership.mock.calls.map((call) => call[0])).toEqual(
          companyId === null ? [] : [tx, tx2],
        );
        expect(repository.currentDatabaseTime.mock.calls.map((call) => call[0])).toEqual([
          tx,
          tx2,
        ]);
        expect(await repository.currentDatabaseTime.mock.results[0]?.value).toBe(firstTime);
        expect(await repository.currentDatabaseTime.mock.results[1]?.value).toBe(secondTime);
        expect(repository.createUserPermission).toHaveBeenCalledOnce();
        expect(repository.createUserPermission.mock.calls[0]?.[0]).toBe(tx);
        expect(audit.record).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['string target column list', { target: 'user_id, permission_id' }],
      ['array target column list', { target: ['user_id', 'permission_id'] }],
      ['string target equal to an index name', { target: 'user_permissions_global_unique' }],
      ['constraintName unknown index', { constraintName: 'some_other_unique_index' }],
      ['index unknown index', { index: 'some_other_unique_index' }],
    ])('does not retry ambiguous or unknown metadata (%s)', async (_name, meta) => {
      repository.findPermissionById.mockResolvedValue({
        id: PERMISSION_ID,
        code: 'plan:manage',
      });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(null);
      repository.createUserPermission.mockRejectedValue(uniqueErrorWithMeta(meta));

      await expect(
        service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          reason: 'temporary access',
          expiresAt: FUTURE,
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(repository.transaction).toHaveBeenCalledOnce();
      expect(repository.createUserPermission).toHaveBeenCalledOnce();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('returns a conflict after one retry when the named permission conflict persists', async () => {
      repository.findPermissionById.mockResolvedValue({
        id: PERMISSION_ID,
        code: 'plan:manage',
      });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(null);
      repository.createUserPermission.mockRejectedValue(
        uniqueError('user_permissions_global_unique'),
      );

      await expect(
        service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          reason: 'temporary access',
          expiresAt: FUTURE,
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(repository.transaction).toHaveBeenCalledTimes(2);
      expect(repository.createUserPermission).toHaveBeenCalledTimes(2);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('canonicalizes mixed-case UUIDs for grant lifecycle calls and audit', async () => {
      const mixedActor = 'ABCDEF12-3456-4789-8ABC-DEF123456789';
      const mixedUser = '12345678-ABCD-4ABC-8ABC-ABCDEF123456';
      const mixedPermission = '87654321-DCBA-4CBA-8CBA-FEDCBA987654';
      const mixedCompany = 'A1B2C3D4-E5F6-47A8-9B0C-D1E2F3A4B5C6';
      repository.findPermissionById.mockResolvedValue({ id: PERMISSION_ID, code: 'catalog:read' });
      repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'active' });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(null);
      repository.createUserPermission.mockResolvedValue(
        makeGrantRow({ companyId: COMPANY_ID }),
      );

      await service.grantPermission(mixedActor, {
        userId: mixedUser,
        permissionId: mixedPermission,
        companyId: mixedCompany,
        reason: 'mixed case',
        expiresAt: FUTURE,
      });

      expect(authorization.authorize).toHaveBeenCalledWith({
        actorUserId: mixedActor.toLowerCase(),
        permission: 'role:manage',
        companyId: mixedCompany.toLowerCase(),
      });
      expect(repository.findPermissionById).toHaveBeenCalledWith(
        tx,
        mixedPermission.toLowerCase(),
      );
      expect(repository.lockMembership).toHaveBeenCalledWith(
        tx,
        mixedCompany.toLowerCase(),
        mixedUser.toLowerCase(),
        'share',
      );
      expect(repository.lockActiveUserPermissionForTuple).toHaveBeenCalledWith(
        tx,
        mixedUser.toLowerCase(),
        mixedPermission.toLowerCase(),
        mixedCompany.toLowerCase(),
      );
      expect(repository.createUserPermission).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          userId: mixedUser.toLowerCase(),
          permissionId: mixedPermission.toLowerCase(),
          companyId: mixedCompany.toLowerCase(),
          grantedBy: mixedActor.toLowerCase(),
        }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorUserId: mixedActor.toLowerCase(),
          companyId: mixedCompany.toLowerCase(),
        }),
      );
    });

    it('does not retry an unexpected unique violation or convert it to success', async () => {
      repository.findPermissionById.mockResolvedValue({
        id: PERMISSION_ID,
        code: 'plan:manage',
      });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(null);
      repository.createUserPermission.mockRejectedValue(
        uniqueError('some_other_unique_index'),
      );

      await expect(
        service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          reason: 'temporary access',
          expiresAt: FUTURE,
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(repository.transaction).toHaveBeenCalledOnce();
    });

    it('maps foreign key and initialization failures explicitly', async () => {
      repository.findPermissionById.mockResolvedValue({
        id: PERMISSION_ID,
        code: 'plan:manage',
      });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(null);
      repository.createUserPermission.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('foreign key', {
          code: 'P2003',
          clientVersion: '7.10.1',
        }),
      );

      await expect(
        service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          reason: 'temporary access',
          expiresAt: FUTURE,
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      repository.transaction.mockRejectedValueOnce(
        new Prisma.PrismaClientInitializationError('down', '7.10.1'),
      );

      await expect(
        service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          reason: 'temporary access',
          expiresAt: FUTURE,
        }),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it('propagates audit failure after grant persistence so the transaction can roll back', async () => {
      const created = makeGrantRow();
      const failure = new Error('audit insert failed');
      repository.findPermissionById.mockResolvedValue({
        id: PERMISSION_ID,
        code: 'plan:manage',
      });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(null);
      repository.createUserPermission.mockResolvedValue(created);
      audit.record.mockRejectedValue(failure);

      await expect(
        service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          reason: 'temporary access',
          expiresAt: FUTURE,
        }),
      ).rejects.toBe(failure);

      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ entityId: GRANT_ID }),
      );
    });

    it('propagates an unexpected persistence failure unchanged', async () => {
      const failure = new Error('connection dropped');
      repository.findPermissionById.mockResolvedValue({
        id: PERMISSION_ID,
        code: 'plan:manage',
      });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(null);
      repository.createUserPermission.mockRejectedValue(failure);

      await expect(
        service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          reason: 'temporary access',
          expiresAt: FUTURE,
        }),
      ).rejects.toBe(failure);
    });

    it('revokes an active company-scoped grant with membership -> grant lock order and audit', async () => {
      const active = makeGrantRow({ companyId: COMPANY_ID });
      const revoked = makeGrantRow({
        companyId: COMPANY_ID,
        revokedAt: new Date(),
        revokedBy: ACTOR_ID,
      });
      repository.findUserPermissionById.mockResolvedValue(active);
      repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'active' });
      repository.lockActiveUserPermissionById.mockResolvedValue(active);
      repository.updateUserPermission.mockResolvedValue(revoked);

      const result = await service.revokePermission(ACTOR_ID, GRANT_ID);

      expect(result).toBe(revoked);
      expect(repository.lockMembership).toHaveBeenCalledWith(
        tx,
        COMPANY_ID,
        USER_ID,
        'share',
      );
      expect(repository.lockMembership.mock.invocationCallOrder[0]).toBeLessThan(
        repository.lockActiveUserPermissionById.mock.invocationCallOrder[0] ?? 0,
      );
      expect(repository.updateUserPermission).toHaveBeenCalledWith(
        tx,
        GRANT_ID,
        expect.objectContaining({ revokedBy: ACTOR_ID, revokedAt: expect.any(Date) }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.permissionRevoked,
          entityType: 'UserPermission',
          entityId: GRANT_ID,
          companyId: COMPANY_ID,
          before: expect.objectContaining({ revokedAt: null }),
          after: expect.objectContaining({ revokedBy: ACTOR_ID }),
        }),
      );
      expect(tx.$transaction).not.toHaveBeenCalled();
    });

    it('revokes a global grant without locking a membership', async () => {
      const active = makeGrantRow();
      const revoked = makeGrantRow({ revokedAt: new Date(), revokedBy: ACTOR_ID });
      repository.findUserPermissionById.mockResolvedValue(active);
      repository.lockActiveUserPermissionById.mockResolvedValue(active);
      repository.updateUserPermission.mockResolvedValue(revoked);

      const result = await service.revokePermission(ACTOR_ID, GRANT_ID);

      expect(result).toBe(revoked);
      expect(repository.lockMembership).not.toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledOnce();
    });

    it('returns 404 for an unknown grant id', async () => {
      repository.findUserPermissionById.mockResolvedValue(null);

      await expect(service.revokePermission(ACTOR_ID, GRANT_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );

      expect(repository.updateUserPermission).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('is idempotent for an already revoked grant', async () => {
      repository.findUserPermissionById.mockResolvedValue(
        makeGrantRow({ revokedAt: PAST, revokedBy: ACTOR_ID }),
      );

      await expect(service.revokePermission(ACTOR_ID, GRANT_ID)).resolves.toBeNull();

      expect(repository.lockActiveUserPermissionById).not.toHaveBeenCalled();
      expect(repository.updateUserPermission).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('is idempotent when a concurrent revoke wins before the grant lock', async () => {
      repository.findUserPermissionById.mockResolvedValue(makeGrantRow());
      repository.lockActiveUserPermissionById.mockResolvedValue(null);

      await expect(service.revokePermission(ACTOR_ID, GRANT_ID)).resolves.toBeNull();

      expect(repository.updateUserPermission).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('company-scoped cleanup handoff', () => {
    it('locks membership before grants, revokes in ascending id order, audits and returns count', async () => {
      const grantOne = makeGrantRow({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        companyId: COMPANY_ID,
      });
      const grantTwo = makeGrantRow({
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        companyId: COMPANY_ID,
      });
      const revokedOne = {
        ...grantOne,
        revokedAt: new Date(),
        revokedBy: ACTOR_ID,
      };
      const revokedTwo = {
        ...grantTwo,
        revokedAt: new Date(),
        revokedBy: ACTOR_ID,
      };
      repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'removed' });
      repository.findActiveCompanyScopedGrantIds.mockResolvedValue([grantTwo.id, grantOne.id]);
      repository.lockUserPermissionById.mockImplementation(async (_tx: unknown, id: string) =>
        id === grantOne.id ? grantOne : grantTwo,
      );
      repository.updateUserPermission.mockImplementation(
        async (_tx: unknown, id: string) =>
          id === grantOne.id ? revokedOne : revokedTwo,
      );

      const count = await cleanupService.revokeCompanyScopedGrants(
        USER_ID,
        COMPANY_ID,
        ACTOR_ID,
        tx as never,
      );

      expect(count).toBe(2);
      expect(repository.transaction).not.toHaveBeenCalled();
      expect(tx.$transaction).not.toHaveBeenCalled();
      expect(repository.lockMembership).toHaveBeenCalledWith(
        tx,
        COMPANY_ID,
        USER_ID,
        'share',
      );
      expect(repository.lockMembership.mock.invocationCallOrder[0]).toBeLessThan(
        repository.findActiveCompanyScopedGrantIds.mock.invocationCallOrder[0] ?? 0,
      );
      expect(repository.findActiveCompanyScopedGrantIds).toHaveBeenCalledWith(
        tx,
        USER_ID,
        COMPANY_ID,
      );
      expect(repository.lockUserPermissionById.mock.calls.map((call) => call[1])).toEqual([
        grantOne.id,
        grantTwo.id,
      ]);
      expect(repository.updateUserPermission.mock.calls.map((call) => call[1])).toEqual([
        grantOne.id,
        grantTwo.id,
      ]);
      expect(audit.record).toHaveBeenCalledTimes(2);
      expect(audit.record.mock.calls[0]?.[0]).toBe(tx);
      expect(audit.record.mock.calls[1]?.[0]).toBe(tx);
      expect(audit.record.mock.calls[0]?.[1]).toMatchObject({
        action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.permissionRevoked,
        entityType: 'UserPermission',
        entityId: grantOne.id,
        companyId: COMPANY_ID,
        before: expect.objectContaining({ revokedAt: null }),
        after: expect.objectContaining({ revokedBy: ACTOR_ID }),
      });
    });

    it('is idempotent when no active company-scoped grant exists', async () => {
      repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'removed' });
      repository.findActiveCompanyScopedGrantIds.mockResolvedValue([]);

      const count = await cleanupService.revokeCompanyScopedGrants(
        USER_ID,
        COMPANY_ID,
        ACTOR_ID,
        tx as never,
      );

      expect(count).toBe(0);
      expect(repository.updateUserPermission).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
      expect(repository.transaction).not.toHaveBeenCalled();
    });

    it('propagates audit failure so the caller can roll back the whole transaction', async () => {
      const grant = makeGrantRow({ companyId: COMPANY_ID });
      const failure = new Error('audit insert failed');
      repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'removed' });
      repository.findActiveCompanyScopedGrantIds.mockResolvedValue([grant.id]);
      repository.lockUserPermissionById.mockResolvedValue(grant);
      repository.updateUserPermission.mockResolvedValue({
        ...grant,
        revokedAt: new Date(),
        revokedBy: ACTOR_ID,
      });
      audit.record.mockRejectedValue(failure);

      await expect(
        cleanupService.revokeCompanyScopedGrants(USER_ID, COMPANY_ID, ACTOR_ID, tx as never),
      ).rejects.toBe(failure);

      expect(repository.transaction).not.toHaveBeenCalled();
      expect(tx.$transaction).not.toHaveBeenCalled();
    });

    it('propagates persistence failure and never starts a nested transaction', async () => {
      const failure = new Error('update failed');
      const grant = makeGrantRow({ companyId: COMPANY_ID });
      repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'removed' });
      repository.findActiveCompanyScopedGrantIds.mockResolvedValue([grant.id]);
      repository.lockUserPermissionById.mockResolvedValue(grant);
      repository.updateUserPermission.mockRejectedValue(failure);

      await expect(
        cleanupService.revokeCompanyScopedGrants(USER_ID, COMPANY_ID, ACTOR_ID, tx as never),
      ).rejects.toBe(failure);

      expect(repository.transaction).not.toHaveBeenCalled();
      expect(tx.$transaction).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it.each([
      ['userId', { userId: 'bad' }],
      ['companyId', { companyId: 'bad' }],
      ['actorId', { actorId: 'bad' }],
    ] as const)('rejects malformed %s before locks', async (_name, overrides) => {
      const args = {
        userId: USER_ID,
        companyId: COMPANY_ID,
        actorId: ACTOR_ID,
        ...overrides,
      };

      await expect(
        cleanupService.revokeCompanyScopedGrants(
          args.userId,
          args.companyId,
          args.actorId,
          tx as never,
        ),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(repository.lockMembership).not.toHaveBeenCalled();
      expect(repository.findActiveCompanyScopedGrantIds).not.toHaveBeenCalled();
    });
  });

  describe('fail-closed authorization (H-2)', () => {
    function serviceWithoutProvider(): AdminService {
      return new AdminService(
        repository as unknown as AdminRepository,
        audit as unknown as AuditService,
      );
    }

    const privilegedCalls: readonly [string, (target: AdminService) => Promise<unknown>][] = [
      [
        'grantPlatformRole',
        (target) => target.grantPlatformRole(ACTOR_ID, { userId: USER_ID, roleId: ROLE_ID }),
      ],
      [
        'revokePlatformRole',
        (target) => target.revokePlatformRole(ACTOR_ID, { userId: USER_ID, roleId: ROLE_ID }),
      ],
      [
        'grantPermission',
        (target) =>
          target.grantPermission(ACTOR_ID, {
            userId: USER_ID,
            permissionId: PERMISSION_ID,
            reason: 'temporary access',
            expiresAt: FUTURE,
          }),
      ],
      ['revokePermission', (target) => target.revokePermission(ACTOR_ID, GRANT_ID)],
    ];

    it.each(privilegedCalls)('%s is denied without an authorization provider', async (_name, call) => {
      const closed = serviceWithoutProvider();

      await expect(call(closed)).rejects.toBeInstanceOf(ForbiddenException);

      expect(repository.transaction).not.toHaveBeenCalled();
      expect(repository.findRoleById).not.toHaveBeenCalled();
      expect(repository.findPermissionById).not.toHaveBeenCalled();
      expect(repository.findUserPermissionById).not.toHaveBeenCalled();
      expect(repository.createUserRole).not.toHaveBeenCalled();
      expect(repository.createUserPermission).not.toHaveBeenCalled();
      expect(repository.updateUserRole).not.toHaveBeenCalled();
      expect(repository.updateUserPermission).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it.each(privilegedCalls)('%s is denied when the provider denies', async (_name, call) => {
      authorization.authorize.mockReturnValue({ allowed: false });

      await expect(call(service)).rejects.toBeInstanceOf(ForbiddenException);

      expect(repository.transaction).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it.each(privilegedCalls)('%s is denied when authorization cannot be verified', async (_name, call) => {
      authorization.authorize
        .mockReturnValueOnce(undefined)
        .mockRejectedValueOnce(new Error('authorization service down'));

      await expect(call(service)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(call(service)).rejects.toBeInstanceOf(ForbiddenException);

      expect(repository.transaction).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('requests role:manage authorization for platform role operations', async () => {
      repository.findRoleById.mockResolvedValue({ id: ROLE_ID, scope: 'platform' });
      repository.lockActivePlatformRole.mockResolvedValue(null);
      repository.createUserRole.mockResolvedValue(makeRoleRow());

      await service.grantPlatformRole(ACTOR_ID, { userId: USER_ID, roleId: ROLE_ID });

      expect(authorization.authorize).toHaveBeenCalledWith({
        actorUserId: ACTOR_ID,
        permission: 'role:manage',
        companyId: null,
      });
    });

    it('passes the target company scope to the authorization request', async () => {
      repository.findPermissionById.mockResolvedValue({ id: PERMISSION_ID, code: 'catalog:read' });
      repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'active' });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(null);
      repository.createUserPermission.mockResolvedValue(makeGrantRow({ companyId: COMPANY_ID }));

      await service.grantPermission(ACTOR_ID, {
        userId: USER_ID,
        permissionId: PERMISSION_ID,
        companyId: COMPANY_ID,
        reason: 'temporary access',
        expiresAt: FUTURE,
      });

      expect(authorization.authorize).toHaveBeenCalledWith({
        actorUserId: ACTOR_ID,
        permission: 'role:manage',
        companyId: COMPANY_ID,
      });
    });
  });

  describe('fresh expiry time after locks (M-1)', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('revokes a grant that expires while the request waits, using fresh database time', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-20T00:00:00.000Z'));
      const freshDbTime = new Date('2026-12-20T00:00:05.000Z');
      const expired = makeGrantRow({ expiresAt: new Date('2026-12-20T00:00:01.000Z') });
      const revoked = makeGrantRow({
        expiresAt: expired.expiresAt as Date,
        revokedAt: freshDbTime,
        revokedBy: ACTOR_ID,
      });
      const created = makeGrantRow({
        id: '88888888-8888-4888-8888-888888888888',
        reason: 'renewed',
      });
      repository.findPermissionById.mockResolvedValue({ id: PERMISSION_ID, code: 'plan:manage' });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(expired);
      repository.currentDatabaseTime.mockResolvedValue(freshDbTime);
      repository.updateUserPermission.mockResolvedValue(revoked);
      repository.createUserPermission.mockResolvedValue(created);

      const result = await service.grantPermission(ACTOR_ID, {
        userId: USER_ID,
        permissionId: PERMISSION_ID,
        reason: 'renewed',
        expiresAt: FUTURE,
      });

      expect(result).toBe(created);
      expect(repository.updateUserPermission).toHaveBeenCalledWith(
        tx,
        GRANT_ID,
        expect.objectContaining({ revokedAt: freshDbTime, revokedBy: ACTOR_ID }),
      );
      expect(repository.createUserPermission).toHaveBeenCalledOnce();
      expect(audit.record).toHaveBeenCalledTimes(2);
    });

    it('evaluates the expiry comparison after membership and grant locks', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-20T00:00:00.000Z'));
      const freshDbTime = new Date('2026-12-20T00:00:05.000Z');
      const expired = makeGrantRow({ expiresAt: PAST });
      repository.findPermissionById.mockResolvedValue({ id: PERMISSION_ID, code: 'catalog:read' });
      repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'active' });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(expired);
      repository.currentDatabaseTime.mockResolvedValue(freshDbTime);
      repository.updateUserPermission.mockResolvedValue({
        ...expired,
        revokedAt: freshDbTime,
        revokedBy: ACTOR_ID,
      });
      repository.createUserPermission.mockResolvedValue(
        makeGrantRow({ id: '88888888-8888-4888-8888-888888888888', companyId: COMPANY_ID }),
      );

      await service.grantPermission(ACTOR_ID, {
        userId: USER_ID,
        permissionId: PERMISSION_ID,
        companyId: COMPANY_ID,
        reason: 'renewed',
        expiresAt: FUTURE,
      });

      const timeOrder = repository.currentDatabaseTime.mock.invocationCallOrder[0] ?? 0;
      expect(repository.lockMembership.mock.invocationCallOrder[0]).toBeLessThan(timeOrder);
      expect(repository.lockActiveUserPermissionForTuple.mock.invocationCallOrder[0]).toBeLessThan(
        timeOrder,
      );
      expect(repository.currentDatabaseTime).toHaveBeenCalledWith(tx);
    });

    it('refreshes database time on the retry path in a new transaction', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-20T00:00:00.000Z'));
      const tx2 = { marker: 'second-transaction', $transaction: vi.fn() };
      let attempt = 0;
      repository.transaction.mockImplementation(
        async (operation: (client: unknown) => Promise<unknown>) =>
          operation(attempt++ === 0 ? tx : tx2),
      );
      const firstTime = new Date('2026-12-20T00:00:02.000Z');
      const secondTime = new Date('2026-12-20T00:00:09.000Z');
      const existing = makeGrantRow({ expiresAt: new Date('2026-12-20T00:00:05.000Z') });
      const revoked = makeGrantRow({
        expiresAt: existing.expiresAt as Date,
        revokedAt: secondTime,
        revokedBy: ACTOR_ID,
      });
      const created = makeGrantRow({
        id: '88888888-8888-4888-8888-888888888888',
        reason: 'renewed',
      });
      repository.findPermissionById.mockResolvedValue({ id: PERMISSION_ID, code: 'plan:manage' });
      repository.lockActiveUserPermissionForTuple
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(existing);
      repository.currentDatabaseTime
        .mockResolvedValueOnce(firstTime)
        .mockResolvedValueOnce(secondTime);
      repository.createUserPermission
        .mockRejectedValueOnce(uniqueError('user_permissions_global_unique'))
        .mockResolvedValueOnce(created);
      repository.updateUserPermission.mockResolvedValue(revoked);

      const result = await service.grantPermission(ACTOR_ID, {
        userId: USER_ID,
        permissionId: PERMISSION_ID,
        reason: 'renewed',
        expiresAt: FUTURE,
      });

      expect(result).toBe(created);
      expect(repository.transaction).toHaveBeenCalledTimes(2);
      expect(repository.currentDatabaseTime.mock.calls.map((call) => call[0])).toEqual([
        tx,
        tx2,
      ]);
      expect(await repository.currentDatabaseTime.mock.results[0]?.value).toBe(firstTime);
      expect(await repository.currentDatabaseTime.mock.results[1]?.value).toBe(secondTime);
      expect(
        repository.lockActiveUserPermissionForTuple.mock.calls.map((call) => call[0]),
      ).toEqual([tx, tx2]);
      expect(repository.updateUserPermission).toHaveBeenCalledOnce();
      expect(repository.updateUserPermission.mock.calls[0]?.[0]).toBe(tx2);
      expect(repository.updateUserPermission).toHaveBeenCalledWith(
        tx2,
        GRANT_ID,
        expect.objectContaining({ revokedAt: secondTime, revokedBy: ACTOR_ID }),
      );
      expect(repository.createUserPermission).toHaveBeenCalledTimes(2);
      expect(repository.createUserPermission.mock.calls.map((call) => call[0])).toEqual([
        tx,
        tx2,
      ]);
      expect(audit.record).toHaveBeenCalledTimes(2);
      expect(audit.record.mock.calls[0]?.[0]).toBe(tx2);
      expect(audit.record.mock.calls[1]?.[0]).toBe(tx2);
      expect(audit.record).not.toHaveBeenCalledWith(tx, expect.anything());
      expect(audit.record.mock.calls.map((call) => call[0])).not.toContain(tx);
    });

    it('uses the same fresh database timestamp for the expiry comparison and revokedAt', async () => {
      vi.useFakeTimers();
      // Application clock is before both the expiry and the database clock.
      vi.setSystemTime(new Date('2026-12-20T00:00:00.000Z'));
      const freshDbTime = new Date('2026-12-20T00:00:05.000Z');
      const expiringExactlyNow = makeGrantRow({ expiresAt: freshDbTime });
      const revoked = makeGrantRow({
        expiresAt: freshDbTime,
        revokedAt: freshDbTime,
        revokedBy: ACTOR_ID,
      });
      const created = makeGrantRow({
        id: '88888888-8888-4888-8888-888888888888',
        reason: 'renewed',
      });
      repository.findPermissionById.mockResolvedValue({ id: PERMISSION_ID, code: 'plan:manage' });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(expiringExactlyNow);
      repository.currentDatabaseTime.mockResolvedValue(freshDbTime);
      repository.updateUserPermission.mockResolvedValue(revoked);
      repository.createUserPermission.mockResolvedValue(created);

      const result = await service.grantPermission(ACTOR_ID, {
        userId: USER_ID,
        permissionId: PERMISSION_ID,
        reason: 'renewed',
        expiresAt: FUTURE,
      });

      expect(result).toBe(created);
      expect(repository.updateUserPermission).toHaveBeenCalledWith(
        tx,
        GRANT_ID,
        expect.objectContaining({ revokedAt: freshDbTime, revokedBy: ACTOR_ID }),
      );
      expect(audit.record.mock.calls[0]?.[1]).toMatchObject({
        action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.permissionRevoked,
        before: expect.objectContaining({ revokedAt: null }),
        after: expect.objectContaining({ revokedAt: freshDbTime }),
      });
    });

    it('does not reject a valid expiry because of application/database clock skew', async () => {
      vi.useFakeTimers();
      // The app clock is ahead of the database clock. The expiry is in the past
      // for the app clock but still in the future for the database clock.
      vi.setSystemTime(new Date('2026-12-20T00:00:10.000Z'));
      const freshDbTime = new Date('2026-12-20T00:00:05.000Z');
      const expiresAt = new Date('2026-12-20T00:00:07.000Z');
      const created = makeGrantRow({ expiresAt });
      repository.findPermissionById.mockResolvedValue({ id: PERMISSION_ID, code: 'plan:manage' });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(null);
      repository.currentDatabaseTime.mockResolvedValue(freshDbTime);
      repository.createUserPermission.mockResolvedValue(created);

      const result = await service.grantPermission(ACTOR_ID, {
        userId: USER_ID,
        permissionId: PERMISSION_ID,
        reason: 'clock skew',
        expiresAt,
      });

      expect(result).toBe(created);
      expect(repository.currentDatabaseTime).toHaveBeenCalledWith(tx);
      expect(repository.createUserPermission).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ expiresAt }),
      );
    });

    it('rejects a grant whose expiry passes before the locks are held', async () => {
      vi.useFakeTimers();
      // Application clock is before the expiry; only database time can reject.
      vi.setSystemTime(new Date('2026-12-20T00:00:00.000Z'));
      const freshDbTime = new Date('2026-12-20T00:00:05.000Z');
      repository.findPermissionById.mockResolvedValue({ id: PERMISSION_ID, code: 'plan:manage' });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(null);
      repository.currentDatabaseTime.mockResolvedValue(freshDbTime);
      repository.createUserPermission.mockResolvedValue(makeGrantRow());

      await expect(
        service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          reason: 'too late',
          expiresAt: new Date('2026-12-20T00:00:04.000Z'),
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(repository.createUserPermission).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('checks requested expiry boundaries against database time, not application time', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-01T00:00:00.000Z'));
      const freshDbTime = new Date('2026-12-20T00:00:05.000Z');
      repository.findPermissionById.mockResolvedValue({ id: PERMISSION_ID, code: 'plan:manage' });
      repository.lockActiveUserPermissionForTuple.mockResolvedValue(null);
      repository.currentDatabaseTime.mockResolvedValue(freshDbTime);
      repository.createUserPermission.mockResolvedValue(makeGrantRow());

      await expect(
        service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          reason: 'just after',
          expiresAt: new Date(freshDbTime.getTime() + 1),
        }),
      ).resolves.toMatchObject({ id: GRANT_ID });
      expect(repository.createUserPermission).toHaveBeenCalledOnce();

      await expect(
        service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          reason: 'exact equality',
          expiresAt: new Date(freshDbTime.getTime()),
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      await expect(
        service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          reason: 'just before',
          expiresAt: new Date(freshDbTime.getTime() - 1),
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(repository.createUserPermission).toHaveBeenCalledOnce();
    });

    it('returns an active grant unchanged just after expiry and revokes at equality or before', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-01T00:00:00.000Z'));
      const freshDbTime = new Date('2026-12-20T00:00:05.000Z');
      const activeJustAfter = makeGrantRow({
        expiresAt: new Date(freshDbTime.getTime() + 1),
      });
      repository.findPermissionById.mockResolvedValue({ id: PERMISSION_ID, code: 'plan:manage' });
      repository.currentDatabaseTime.mockResolvedValue(freshDbTime);

      repository.lockActiveUserPermissionForTuple.mockResolvedValueOnce(activeJustAfter);
      const activeResult = await service.grantPermission(ACTOR_ID, {
        userId: USER_ID,
        permissionId: PERMISSION_ID,
        reason: 'still active',
        expiresAt: FUTURE,
      });
      expect(activeResult).toBe(activeJustAfter);
      expect(repository.updateUserPermission).not.toHaveBeenCalled();
      expect(repository.createUserPermission).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();

      for (const delta of [0, -1]) {
        const expired = makeGrantRow({
          expiresAt: new Date(freshDbTime.getTime() + delta),
        });
        const revoked = makeGrantRow({
          expiresAt: expired.expiresAt as Date,
          revokedAt: freshDbTime,
          revokedBy: ACTOR_ID,
        });
        repository.lockActiveUserPermissionForTuple.mockResolvedValueOnce(expired);
        repository.updateUserPermission.mockResolvedValueOnce(revoked);
        repository.createUserPermission.mockResolvedValueOnce(
          makeGrantRow({ id: '88888888-8888-4888-8888-888888888888' }),
        );

        await service.grantPermission(ACTOR_ID, {
          userId: USER_ID,
          permissionId: PERMISSION_ID,
          reason: 'expired boundary',
          expiresAt: FUTURE,
        });
      }
      expect(repository.updateUserPermission).toHaveBeenCalledTimes(2);
      for (const call of repository.updateUserPermission.mock.calls) {
        expect(call[2]).toMatchObject({ revokedAt: freshDbTime });
      }
    });
  });

  describe('deterministic grant locking and revoke semantics (M-2, M-3)', () => {
    const GRANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const GRANT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const GRANT_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

    it('locks each grant id individually in ascending order', async () => {
      const grantA = makeGrantRow({ id: GRANT_A, companyId: COMPANY_ID });
      const grantB = makeGrantRow({ id: GRANT_B, companyId: COMPANY_ID });
      const grantC = makeGrantRow({ id: GRANT_C, companyId: COMPANY_ID });
      repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'removed' });
      repository.findActiveCompanyScopedGrantIds.mockResolvedValue([GRANT_C, GRANT_A, GRANT_B]);
      repository.lockUserPermissionById.mockImplementation(async (_tx: unknown, id: string) => {
        if (id === GRANT_A) return grantA;
        if (id === GRANT_B) return grantB;
        return grantC;
      });
      repository.updateUserPermission.mockImplementation(async (_tx: unknown, id: string) => ({
        ...(id === GRANT_A ? grantA : id === GRANT_B ? grantB : grantC),
        revokedAt: NOW,
        revokedBy: ACTOR_ID,
      }));

      const count = await cleanupService.revokeCompanyScopedGrants(
        USER_ID,
        COMPANY_ID,
        ACTOR_ID,
        tx as never,
      );

      expect(count).toBe(3);
      expect(repository.lockUserPermissionById.mock.calls.map((call) => call[1])).toEqual([
        GRANT_A,
        GRANT_B,
        GRANT_C,
      ]);
      expect(repository.lockUserPermissionById.mock.calls.every((call) => call[0] === tx)).toBe(true);
      expect(repository.updateUserPermission.mock.calls.map((call) => call[1])).toEqual([
        GRANT_A,
        GRANT_B,
        GRANT_C,
      ]);
      expect(repository.transaction).not.toHaveBeenCalled();
      expect(tx.$transaction).not.toHaveBeenCalled();
    });

    it('re-checks eligibility after each lock and skips a row revoked while waiting', async () => {
      const active = makeGrantRow({ id: GRANT_A, companyId: COMPANY_ID });
      const revokedWhileWaiting = makeGrantRow({
        id: GRANT_B,
        companyId: COMPANY_ID,
        revokedAt: NOW,
        revokedBy: ACTOR_ID,
      });
      const missing = null;
      repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'removed' });
      repository.findActiveCompanyScopedGrantIds.mockResolvedValue([GRANT_A, GRANT_B, GRANT_C]);
      repository.lockUserPermissionById
        .mockResolvedValueOnce(active)
        .mockResolvedValueOnce(revokedWhileWaiting)
        .mockResolvedValueOnce(missing);
      repository.updateUserPermission.mockResolvedValue({
        ...active,
        revokedAt: NOW,
        revokedBy: ACTOR_ID,
      });

      const count = await cleanupService.revokeCompanyScopedGrants(
        USER_ID,
        COMPANY_ID,
        ACTOR_ID,
        tx as never,
      );

      expect(count).toBe(1);
      expect(repository.lockUserPermissionById).toHaveBeenCalledTimes(3);
      expect(repository.updateUserPermission).toHaveBeenCalledTimes(1);
      expect(repository.updateUserPermission).toHaveBeenCalledWith(
        tx,
        GRANT_A,
        expect.objectContaining({ revokedBy: ACTOR_ID }),
      );
      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record.mock.calls[0]?.[0]).toBe(tx);
      expect(audit.record.mock.calls[0]?.[1]).toMatchObject({ entityId: GRANT_A });
    });

    it('skips a locked row that belongs to another user or company', async () => {
      const foreign = makeGrantRow({
        id: GRANT_A,
        companyId: '99999999-9999-4999-8999-999999999999',
      });
      repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'removed' });
      repository.findActiveCompanyScopedGrantIds.mockResolvedValue([GRANT_A]);
      repository.lockUserPermissionById.mockResolvedValue(foreign);

      const count = await cleanupService.revokeCompanyScopedGrants(
        USER_ID,
        COMPANY_ID,
        ACTOR_ID,
        tx as never,
      );

      expect(count).toBe(0);
      expect(repository.updateUserPermission).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('revokePermission revokes only the referenced grant row and keeps history', async () => {
      const active = makeGrantRow();
      const revoked = makeGrantRow({ revokedAt: NOW, revokedBy: ACTOR_ID });
      repository.findUserPermissionById.mockResolvedValue(active);
      repository.lockActiveUserPermissionById.mockResolvedValue(active);
      repository.updateUserPermission.mockResolvedValue(revoked);

      await service.revokePermission(ACTOR_ID, GRANT_ID);

      expect(repository.updateUserPermission).toHaveBeenCalledOnce();
      expect(repository.updateUserPermission).toHaveBeenCalledWith(
        tx,
        GRANT_ID,
        expect.objectContaining({ revokedBy: ACTOR_ID, revokedAt: expect.any(Date) }),
      );
      expect(repository.createUserPermission).not.toHaveBeenCalled();
      expect(repository.findActiveCompanyScopedGrantIds).not.toHaveBeenCalled();
    });
  });
});
