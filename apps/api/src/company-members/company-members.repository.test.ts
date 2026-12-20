import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Prisma } from '../generated/prisma/client.js';
import type { CompanyMember } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { CompanyMembersRepository } from './company-members.repository.js';

const MEMBER = {
  id: 'member-1',
  companyId: 'company-1',
  userId: 'user-2',
  roleId: 'role-1',
  status: 'active',
  invitedBy: 'user-1',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
} as unknown as CompanyMember;

describe('CompanyMembersRepository', () => {
  let companyMember: {
    create: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };
  let role: { findFirst: ReturnType<typeof vi.fn> };
  let prisma: {
    companyMember: typeof companyMember;
    role: typeof role;
    $transaction: ReturnType<typeof vi.fn>;
  };
  let repository: CompanyMembersRepository;

  beforeEach(() => {
    companyMember = {
      create: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      updateMany: vi.fn(),
    };
    role = { findFirst: vi.fn() };
    prisma = {
      companyMember,
      role,
      $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) =>
        callback({ companyMember, role }),
      ),
    };
    repository = new CompanyMembersRepository(prisma as unknown as PrismaService);
  });

  it('creates a membership row', async () => {
    companyMember.create.mockResolvedValue(MEMBER);
    const data = {
      id: 'member-1',
      companyId: 'company-1',
      userId: 'user-2',
      roleId: 'role-1',
      status: 'active',
      invitedBy: 'user-1',
    };

    const result = await repository.create(data as never);

    expect(result).toBe(MEMBER);
    expect(companyMember.create).toHaveBeenCalledWith({ data });
  });

  it('finds a membership by company and user', async () => {
    companyMember.findFirst.mockResolvedValue(MEMBER);

    const result = await repository.findMembership('company-1', 'user-2');

    expect(result).toBe(MEMBER);
    expect(companyMember.findFirst).toHaveBeenCalledWith({
      where: { companyId: 'company-1', userId: 'user-2' },
    });
  });

  it('lists members with pagination', async () => {
    companyMember.findMany.mockResolvedValue([MEMBER]);
    companyMember.count.mockResolvedValue(1);

    const result = await repository.findPageForCompany('company-1', {
      skip: 0,
      take: 20,
    });

    expect(result).toEqual({ items: [MEMBER], total: 1 });
    expect(companyMember.findMany).toHaveBeenCalledWith({
      where: { companyId: 'company-1' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip: 0,
      take: 20,
    });
    expect(companyMember.count).toHaveBeenCalledWith({
      where: { companyId: 'company-1' },
    });
  });

  it('finds a role by id', async () => {
    role.findFirst.mockResolvedValue({ id: 'role-1', scope: 'company' });

    const result = await repository.findRoleById('role-1');

    expect(result).toMatchObject({ id: 'role-1' });
    expect(role.findFirst).toHaveBeenCalledWith({ where: { id: 'role-1' } });
  });

  it('runs a callback in one Prisma transaction with the transaction client', async () => {
    const operation = vi.fn(async (tx: Prisma.TransactionClient) => {
      expect((tx as unknown as { marker?: string }).marker).toBe('caller-transaction');
      return 'done';
    });
    prisma.$transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({ marker: 'caller-transaction' }),
    );

    const result = await repository.transaction(operation);

    expect(result).toBe('done');
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
    expect(prisma.$transaction.mock.calls[0]?.[1]).toEqual({ isolationLevel: 'ReadCommitted' });
    expect(operation).toHaveBeenCalledOnce();
  });

  it('marks an active membership removed through the supplied transaction', async () => {
    companyMember.updateMany.mockResolvedValue({ count: 1 });
    companyMember.findFirst.mockResolvedValue({ ...MEMBER, status: 'removed' });
    const tx = { companyMember } as never;

    const result = await repository.markMembershipRemoved(tx, 'company-1', 'user-2');

    expect(result).toMatchObject({ status: 'removed' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(companyMember.updateMany).toHaveBeenCalledWith({
      where: { companyId: 'company-1', userId: 'user-2', status: 'active' },
      data: { status: 'removed' },
    });
    expect(companyMember.findFirst).toHaveBeenCalledWith({
      where: { companyId: 'company-1', userId: 'user-2' },
    });
  });

  it('throws 404 when the membership is not active', async () => {
    companyMember.updateMany.mockResolvedValue({ count: 0 });
    const tx = { companyMember } as never;

    await expect(
      repository.markMembershipRemoved(tx, 'company-1', 'user-2'),
    ).rejects.toThrow();

    expect(companyMember.findFirst).not.toHaveBeenCalled();
  });
});
