import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Prisma } from '../generated/prisma/client.js';
import type { Company } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { CompaniesRepository } from './companies.repository.js';

const COMPANY = {
  id: 'company-1',
  type: 'store',
  name: 'Store Co',
  stir: null,
  legalAddress: null,
  regionId: null,
  districtId: null,
  logoUrl: null,
  description: null,
  status: 'pending',
  verifiedAt: null,
  verifiedBy: null,
  suspendedAt: null,
  suspendedReason: null,
  primaryUserId: 'user-1',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  deletedAt: null,
} as unknown as Company;

describe('CompaniesRepository', () => {
  let company: {
    create: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  let repository: CompaniesRepository;

  beforeEach(() => {
    company = {
      create: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
    };
    repository = new CompaniesRepository({ company } as unknown as PrismaService);
  });

  it('creates only a company row', async () => {
    company.create.mockResolvedValue(COMPANY);
    const data: Prisma.CompanyUncheckedCreateInput = {
      id: 'company-1',
      type: 'store',
      name: 'Store Co',
      status: 'pending',
      primaryUserId: 'user-1',
    };

    const result = await repository.create(data);

    expect(result).toBe(COMPANY);
    expect(company.create).toHaveBeenCalledWith({ data });
  });

  it('reads a company through the owner-or-active-member predicate', async () => {
    company.findFirst.mockResolvedValue(COMPANY);

    const result = await repository.findByIdForUser('user-1', 'company-1');

    expect(result).toBe(COMPANY);
    expect(company.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'company-1',
        deletedAt: null,
        OR: [
          { primaryUserId: 'user-1' },
          { members: { some: { userId: 'user-1', status: 'active' } } },
        ],
      },
    });
  });

  it('returns null for a foreign company id', async () => {
    company.findFirst.mockResolvedValue(null);

    const result = await repository.findByIdForUser('user-2', 'company-1');

    expect(result).toBeNull();
    expect(company.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'company-1',
        deletedAt: null,
        OR: [
          { primaryUserId: 'user-2' },
          { members: { some: { userId: 'user-2', status: 'active' } } },
        ],
      },
    });
  });

  it('lists only accessible companies with deterministic ordering and pagination', async () => {
    company.findMany.mockResolvedValue([COMPANY]);
    company.count.mockResolvedValue(1);

    const result = await repository.findPageForUser('user-1', { skip: 0, take: 20 });

    expect(result).toEqual({ items: [COMPANY], total: 1 });
    expect(company.findMany).toHaveBeenCalledWith({
      where: {
        deletedAt: null,
        OR: [
          { primaryUserId: 'user-1' },
          { members: { some: { userId: 'user-1', status: 'active' } } },
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: 0,
      take: 20,
    });
    expect(company.count).toHaveBeenCalledWith({
      where: {
        deletedAt: null,
        OR: [
          { primaryUserId: 'user-1' },
          { members: { some: { userId: 'user-1', status: 'active' } } },
        ],
      },
    });
  });

  it('updates only through the tenant-scoped predicate', async () => {
    company.update.mockResolvedValue({ ...COMPANY, name: 'New name' });

    const result = await repository.updateForUser('user-1', 'company-1', {
      name: 'New name',
    });

    expect(result).toMatchObject({ name: 'New name' });
    expect(company.update).toHaveBeenCalledWith({
      where: {
        id: 'company-1',
        deletedAt: null,
        OR: [
          { primaryUserId: 'user-1' },
          { members: { some: { userId: 'user-1', status: 'active' } } },
        ],
      },
      data: { name: 'New name' },
    });
  });
});
