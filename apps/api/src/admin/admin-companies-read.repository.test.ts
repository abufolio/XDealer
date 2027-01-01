import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PrismaService } from '../prisma/prisma.service.js';
import { CompanyStatus } from '../generated/prisma/enums.js';
import { AdminRepository } from './admin.repository.js';

const COMPANY = '44444444-4444-4444-8444-444444444444';
const REGION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NOW = new Date('2026-12-31T12:00:00.000Z');

const SUMMARY = {
  id: COMPANY,
  name: 'Dealer Co',
  type: 'dealer',
  status: CompanyStatus.pending,
  regionId: REGION,
  logoUrl: null,
  createdAt: NOW,
  updatedAt: NOW,
};

describe('AdminRepository dealer read queries', () => {
  let findMany: ReturnType<typeof vi.fn>;
  let count: ReturnType<typeof vi.fn>;
  let findFirst: ReturnType<typeof vi.fn>;
  let repository: AdminRepository;

  beforeEach(() => {
    findMany = vi.fn(async () => [SUMMARY]);
    count = vi.fn(async () => 1);
    findFirst = vi.fn(async () => null);
    const prisma = {
      company: { findMany, count, findFirst },
    };
    repository = new AdminRepository(prisma as unknown as PrismaService);
  });

  it('applies dealer eligibility, filters and stable ordering in the list query', async () => {
    const result = await repository.findDealerCompanies({
      status: CompanyStatus.verified,
      regionId: REGION,
      q: 'Dealer',
      skip: 20,
      take: 20,
      sortBy: 'name',
      sortOrder: 'asc',
    });

    expect(result).toEqual({ items: [SUMMARY], total: 1 });
    expect(findMany).toHaveBeenCalledOnce();
    expect(count).toHaveBeenCalledOnce();
    const listArgs = findMany.mock.calls[0]?.[0] as Record<string, unknown>;
    const countArgs = count.mock.calls[0]?.[0] as Record<string, unknown>;

    const expectedWhere = {
      type: 'dealer',
      deletedAt: null,
      status: CompanyStatus.verified,
      regionId: REGION,
      name: { contains: 'Dealer', mode: 'insensitive' },
    };
    expect(listArgs['where']).toEqual(expectedWhere);
    expect(countArgs['where']).toEqual(expectedWhere);
    expect(listArgs['orderBy']).toEqual([{ name: 'asc' }, { id: 'asc' }]);
    expect(listArgs['skip']).toBe(20);
    expect(listArgs['take']).toBe(20);
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('uses a narrow projected list select with no sensitive or internal columns', async () => {
    await repository.findDealerCompanies({
      skip: 0,
      take: 20,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    });

    const listArgs = findMany.mock.calls[0]?.[0] as {
      select: Record<string, unknown>;
      orderBy: unknown;
    };
    expect(Object.keys(listArgs.select).sort()).toEqual([
      'createdAt',
      'id',
      'logoUrl',
      'name',
      'regionId',
      'status',
      'type',
      'updatedAt',
    ]);
    for (const excluded of [
      'stir',
      'dealer',
      'primaryUserId',
      'verifiedBy',
      'deletedAt',
      'suspendedReason',
      'suspendedAt',
      'description',
      'legalAddress',
      'districtId',
    ]) {
      expect(listArgs.select).not.toHaveProperty(excluded);
    }
    expect(listArgs.orderBy).toEqual([{ createdAt: 'desc' }, { id: 'asc' }]);
  });

  it('applies dealer-only, non-deleted eligibility to the detail query', async () => {
    await repository.findDealerCompanyById(COMPANY);

    expect(findFirst).toHaveBeenCalledOnce();
    const args = findFirst.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
      select: Record<string, unknown>;
    };
    expect(args.where).toEqual({
      id: COMPANY,
      type: 'dealer',
      deletedAt: null,
    });
    expect(Object.keys(args.select).sort()).toEqual([
      'createdAt',
      'dealer',
      'id',
      'logoUrl',
      'name',
      'regionId',
      'status',
      'stir',
      'type',
      'updatedAt',
    ]);
    expect(args.select['dealer']).toEqual({ select: { phone: true } });
    expect(findMany).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
  });

  it('returns null from the detail query when no eligible dealer exists', async () => {
    await expect(repository.findDealerCompanyById(COMPANY)).resolves.toBeNull();
  });
});
