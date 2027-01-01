import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AdminRepository } from './admin.repository.js';

const USER_ID = '22222222-2222-4222-8222-222222222222';
const COMPANY_ID = '33333333-3333-4333-8333-333333333333';
const ROLE_ID = '44444444-4444-4444-8444-444444444444';
const PERMISSION_ID = '55555555-5555-4555-8555-555555555555';
const GRANT_ID = '66666666-6666-4666-8666-666666666666';

const GRANT_ROW = {
  id: GRANT_ID,
  userId: USER_ID,
  permissionId: PERMISSION_ID,
  companyId: COMPANY_ID,
  grantedBy: '11111111-1111-4111-8111-111111111111',
  reason: 'support',
  expiresAt: new Date('2099-01-01T00:00:00.000Z'),
  revokedAt: null,
  revokedBy: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};

function sqlOf(call: unknown[]): string {
  const strings = call[0] as TemplateStringsArray;
  return strings.join('?');
}

function valuesOf(call: unknown[]): unknown[] {
  return call.slice(1);
}

describe('AdminRepository', () => {
  let queryRaw: ReturnType<typeof vi.fn>;
  let tx: {
    $queryRaw: ReturnType<typeof vi.fn>;
    role: { findFirst: ReturnType<typeof vi.fn> };
    permission: { findFirst: ReturnType<typeof vi.fn> };
    userPermission: {
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    userRole: {
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
  };
  let prisma: {
    $transaction: ReturnType<typeof vi.fn>;
  };
  let repository: AdminRepository;

  beforeEach(() => {
    queryRaw = vi.fn();
    tx = {
      $queryRaw: queryRaw,
      role: { findFirst: vi.fn() },
      permission: { findFirst: vi.fn() },
      userPermission: {
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      userRole: {
        create: vi.fn(),
        update: vi.fn(),
      },
    };
    prisma = {
      $transaction: vi.fn(async (callback: (client: unknown) => Promise<unknown>) =>
        callback(tx),
      ),
    };
    repository = new AdminRepository(prisma as unknown as PrismaService);
  });

  it('runs one Prisma interactive transaction with READ COMMITTED isolation and passes its client', async () => {
    const operation = vi.fn(async (client: unknown) => {
      expect(client).toBe(tx);
      return 'ok';
    });

    await expect(repository.transaction(operation)).resolves.toBe('ok');
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
    expect(prisma.$transaction.mock.calls[0]?.[1]).toEqual({ isolationLevel: 'ReadCommitted' });
    expect(operation).toHaveBeenCalledWith(tx);
  });

  it('reads the database clock through the supplied transaction client with clock_timestamp()', async () => {
    queryRaw.mockResolvedValue([{ now: new Date('2026-12-20T00:00:05.000Z') }]);

    const now = await repository.currentDatabaseTime(tx as unknown as Prisma.TransactionClient);

    expect(now).toEqual(new Date('2026-12-20T00:00:05.000Z'));
    expect(queryRaw).toHaveBeenCalledOnce();
    const sql = sqlOf(queryRaw.mock.calls[0] ?? []);
    expect(sql).toContain('clock_timestamp()');
    expect(sql).not.toContain('now()');
    expect(tx.$queryRaw).toHaveBeenCalledOnce();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('runs the clock query only on the caller-supplied transaction client', async () => {
    const otherQueryRaw = vi.fn().mockResolvedValue([
      { now: new Date('2026-12-20T00:00:07.000Z') },
    ]);
    const otherTx = { ...tx, $queryRaw: otherQueryRaw };

    const now = await repository.currentDatabaseTime(
      otherTx as unknown as Prisma.TransactionClient,
    );

    expect(now).toEqual(new Date('2026-12-20T00:00:07.000Z'));
    expect(otherQueryRaw).toHaveBeenCalledOnce();
    expect(queryRaw).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('normalizes a string database time value to a Date', async () => {
    queryRaw.mockResolvedValue([{ now: '2026-12-20T00:00:05.000Z' }]);

    const now = await repository.currentDatabaseTime(tx as unknown as Prisma.TransactionClient);

    expect(now).toBeInstanceOf(Date);
    expect(now.toISOString()).toBe('2026-12-20T00:00:05.000Z');
  });

  it('fails when the database time query returns no row', async () => {
    queryRaw.mockResolvedValue([]);

    await expect(
      repository.currentDatabaseTime(tx as unknown as Prisma.TransactionClient),
    ).rejects.toThrow();
  });

  it('locks membership FOR SHARE when requested', async () => {
    queryRaw.mockResolvedValue([{ id: 'member-1', status: 'active' }]);

    const row = await repository.lockMembership(
      tx as unknown as Prisma.TransactionClient,
      COMPANY_ID,
      USER_ID,
      'share',
    );

    expect(row).toEqual({ id: 'member-1', status: 'active' });
    const sql = sqlOf(queryRaw.mock.calls[0] ?? []);
    expect(sql).toContain('FROM "company_members"');
    expect(sql).toContain('FOR SHARE');
    expect(sql).not.toContain('FOR UPDATE');
    expect(valuesOf(queryRaw.mock.calls[0] ?? [])).toEqual([COMPANY_ID, USER_ID]);
  });

  it('locks membership FOR UPDATE when requested', async () => {
    queryRaw.mockResolvedValue([]);

    await expect(
      repository.lockMembership(
        tx as unknown as Prisma.TransactionClient,
        COMPANY_ID,
        USER_ID,
        'update',
      ),
    ).resolves.toBeNull();

    const sql = sqlOf(queryRaw.mock.calls[0] ?? []);
    expect(sql).toContain('FOR UPDATE');
    expect(valuesOf(queryRaw.mock.calls[0] ?? [])).toEqual([COMPANY_ID, USER_ID]);
  });

  it('locks the active platform role FOR UPDATE and maps snake_case rows', async () => {
    queryRaw.mockResolvedValue([
      {
        id: 'assignment-1',
        userId: USER_ID,
        roleId: ROLE_ID,
        grantedBy: null,
        revokedAt: null,
        revokedBy: null,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ]);

    const row = await repository.lockActivePlatformRole(
      tx as unknown as Prisma.TransactionClient,
      USER_ID,
      ROLE_ID,
    );

    expect(row).toMatchObject({
      id: 'assignment-1',
      userId: USER_ID,
      roleId: ROLE_ID,
      grantedBy: null,
      revokedAt: null,
    });
    expect(row?.createdAt).toBeInstanceOf(Date);
    const sql = sqlOf(queryRaw.mock.calls[0] ?? []);
    expect(sql).toContain('FROM "user_roles"');
    expect(sql).toContain('"revoked_at" IS NULL');
    expect(sql).toContain('FOR UPDATE');
    expect(valuesOf(queryRaw.mock.calls[0] ?? [])).toEqual([USER_ID, ROLE_ID]);
  });

  it('locks the active global permission tuple with company_id IS NULL', async () => {
    queryRaw.mockResolvedValue([GRANT_ROW]);

    const row = await repository.lockActiveUserPermissionForTuple(
      tx as unknown as Prisma.TransactionClient,
      USER_ID,
      PERMISSION_ID,
      null,
    );

    expect(row).toMatchObject({ id: GRANT_ID, companyId: COMPANY_ID });
    const sql = sqlOf(queryRaw.mock.calls[0] ?? []);
    expect(sql).toContain('FROM "user_permissions"');
    expect(sql).toContain('"company_id" IS NULL');
    expect(sql).toContain('FOR UPDATE');
    expect(valuesOf(queryRaw.mock.calls[0] ?? [])).toEqual([USER_ID, PERMISSION_ID]);
  });

  it('locks the active company-scoped permission tuple with company_id equality', async () => {
    queryRaw.mockResolvedValue([GRANT_ROW]);

    await repository.lockActiveUserPermissionForTuple(
      tx as unknown as Prisma.TransactionClient,
      USER_ID,
      PERMISSION_ID,
      COMPANY_ID,
    );

    const sql = sqlOf(queryRaw.mock.calls[0] ?? []);
    expect(sql).toContain('"company_id" = ?::uuid');
    expect(sql).toContain('FOR UPDATE');
    expect(valuesOf(queryRaw.mock.calls[0] ?? [])).toEqual([
      USER_ID,
      PERMISSION_ID,
      COMPANY_ID,
    ]);
  });

  it('locks one active grant by id FOR UPDATE', async () => {
    queryRaw.mockResolvedValue([GRANT_ROW]);

    const row = await repository.lockActiveUserPermissionById(
      tx as unknown as Prisma.TransactionClient,
      GRANT_ID,
    );

    expect(row).toMatchObject({ id: GRANT_ID });
    const sql = sqlOf(queryRaw.mock.calls[0] ?? []);
    expect(sql).toContain('WHERE "id" = ?::uuid');
    expect(sql).toContain('"revoked_at" IS NULL');
    expect(sql).toContain('FOR UPDATE');
    expect(valuesOf(queryRaw.mock.calls[0] ?? [])).toEqual([GRANT_ID]);
  });

  it('reads active company-scoped grant ids ordered ascending without a row lock', async () => {
    queryRaw.mockResolvedValue([{ id: GRANT_ID }]);

    const ids = await repository.findActiveCompanyScopedGrantIds(
      tx as unknown as Prisma.TransactionClient,
      USER_ID,
      COMPANY_ID,
    );

    expect(ids).toEqual([GRANT_ID]);
    const sql = sqlOf(queryRaw.mock.calls[0] ?? []);
    expect(sql).toContain('SELECT "id"');
    expect(sql).toContain('"company_id" = ?::uuid');
    expect(sql).toContain('"revoked_at" IS NULL');
    expect(sql).toContain('ORDER BY "id" ASC');
    expect(sql).not.toContain('FOR UPDATE');
    expect(sql).not.toContain('FOR SHARE');
    expect(valuesOf(queryRaw.mock.calls[0] ?? [])).toEqual([USER_ID, COMPANY_ID]);
  });

  it('locks one grant row by id FOR UPDATE with a bound parameter and no revoked filter', async () => {
    queryRaw.mockResolvedValue([GRANT_ROW]);

    const row = await repository.lockUserPermissionById(
      tx as unknown as Prisma.TransactionClient,
      GRANT_ID,
    );

    expect(row).toMatchObject({ id: GRANT_ID, userId: USER_ID, companyId: COMPANY_ID });
    const sql = sqlOf(queryRaw.mock.calls[0] ?? []);
    expect(sql).toContain('FROM "user_permissions"');
    expect(sql).toContain('WHERE "id" = ?::uuid');
    expect(sql).toContain('FOR UPDATE');
    expect(sql).not.toContain('"revoked_at" IS NULL');
    expect(valuesOf(queryRaw.mock.calls[0] ?? [])).toEqual([GRANT_ID]);
  });

  it('returns null when the locked grant id does not exist', async () => {
    queryRaw.mockResolvedValue([]);

    const row = await repository.lockUserPermissionById(
      tx as unknown as Prisma.TransactionClient,
      GRANT_ID,
    );

    expect(row).toBeNull();
  });

  it('uses read-only model lookups for roles, permissions and grant resolution', async () => {
    tx.role.findFirst.mockResolvedValue({ id: ROLE_ID });
    tx.permission.findFirst.mockResolvedValue({ id: PERMISSION_ID });
    tx.userPermission.findFirst.mockResolvedValue(GRANT_ROW);
    const client = tx as unknown as Prisma.TransactionClient;

    await repository.findRoleById(client, ROLE_ID);
    await repository.findPermissionById(client, PERMISSION_ID);
    await repository.findUserPermissionById(client, GRANT_ID);

    expect(tx.role.findFirst).toHaveBeenCalledWith({ where: { id: ROLE_ID } });
    expect(tx.permission.findFirst).toHaveBeenCalledWith({ where: { id: PERMISSION_ID } });
    expect(tx.userPermission.findFirst).toHaveBeenCalledWith({ where: { id: GRANT_ID } });
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('locks a company FOR UPDATE with the type in the locked projection', async () => {
    queryRaw.mockResolvedValue([
      {
        id: COMPANY_ID,
        type: 'dealer',
        status: 'pending',
        primaryUserId: USER_ID,
        verifiedAt: null,
        verifiedBy: null,
        suspendedAt: null,
        suspendedReason: null,
        deletedAt: null,
      },
    ]);

    const row = await repository.lockCompanyById(tx as unknown as Prisma.TransactionClient, COMPANY_ID);

    expect(row).toEqual({
      id: COMPANY_ID,
      type: 'dealer',
      status: 'pending',
      primaryUserId: USER_ID,
      verifiedAt: null,
      verifiedBy: null,
      suspendedAt: null,
      suspendedReason: null,
      deletedAt: null,
    });
    const call = queryRaw.mock.calls[0] ?? [];
    const sql = sqlOf(call);
    expect(sql).toContain('FROM "companies"');
    expect(sql).toContain('"type"::text AS "type"');
    expect(sql).toContain('WHERE "id" = ?::uuid');
    expect(sql).toContain('FOR UPDATE');
    expect(sql).not.toContain('FOR SHARE');
    expect(sql).not.toContain('"deleted_at" IS NULL');
    expect(valuesOf(call)).toEqual([COMPANY_ID]);
    expect(queryRaw).toHaveBeenCalledOnce();
  });

  it('maps a locked store company type correctly', async () => {
    queryRaw.mockResolvedValue([
      {
        id: COMPANY_ID,
        type: 'store',
        status: 'verified',
        primaryUserId: USER_ID,
        verifiedAt: new Date('2026-12-01T00:00:00.000Z'),
        verifiedBy: USER_ID,
        suspendedAt: null,
        suspendedReason: null,
        deletedAt: null,
      },
    ]);

    const row = await repository.lockCompanyById(tx as unknown as Prisma.TransactionClient, COMPANY_ID);

    expect(row?.type).toBe('store');
    expect(row?.verifiedAt).toEqual(new Date('2026-12-01T00:00:00.000Z'));
  });

  it('returns null when the locked company does not exist', async () => {
    queryRaw.mockResolvedValue([]);

    const row = await repository.lockCompanyById(tx as unknown as Prisma.TransactionClient, COMPANY_ID);

    expect(row).toBeNull();
  });

  it('writes user roles and permissions through the supplied transaction', async () => {
    const client = tx as unknown as Prisma.TransactionClient;
    tx.userRole.create.mockResolvedValue({ id: 'assignment-1' });
    tx.userRole.update.mockResolvedValue({ id: 'assignment-1', revokedBy: USER_ID });
    tx.userPermission.create.mockResolvedValue(GRANT_ROW);
    tx.userPermission.update.mockResolvedValue(GRANT_ROW);

    await repository.createUserRole(client, { id: 'assignment-1' } as never);
    await repository.updateUserRole(client, 'assignment-1', { revokedBy: USER_ID });
    await repository.createUserPermission(client, { id: GRANT_ID } as never);
    await repository.updateUserPermission(client, GRANT_ID, { revokedBy: USER_ID });

    expect(tx.userRole.create).toHaveBeenCalledWith({ data: { id: 'assignment-1' } });
    expect(tx.userRole.update).toHaveBeenCalledWith({
      where: { id: 'assignment-1' },
      data: { revokedBy: USER_ID },
    });
    expect(tx.userPermission.create).toHaveBeenCalledWith({ data: { id: GRANT_ID } });
    expect(tx.userPermission.update).toHaveBeenCalledWith({
      where: { id: GRANT_ID },
      data: { revokedBy: USER_ID },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
