import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import type { PrismaService } from '../prisma/prisma.service.js';
import { StoreContextResolver } from './store-context.resolver.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const COMPANY_ID = '22222222-2222-4222-8222-222222222222';
const REGION_ID = '33333333-3333-4333-8333-333333333333';

function makeHarness() {
  const prisma = {
    company: { findFirst: vi.fn() },
    companyMember: { findFirst: vi.fn() },
  };
  const resolver = new StoreContextResolver(prisma as unknown as PrismaService);
  return { resolver, prisma };
}

describe('StoreContextResolver', () => {
  let harness: ReturnType<typeof makeHarness>;

  beforeEach(() => {
    harness = makeHarness();
    harness.prisma.company.findFirst.mockResolvedValue({
      id: COMPANY_ID,
      type: 'store',
      regionId: REGION_ID,
      deletedAt: null,
    });
    harness.prisma.companyMember.findFirst.mockResolvedValue({ id: 'member-1' });
  });

  it('returns a frozen trusted context with companyId and regionId', async () => {
    const context = await harness.resolver.resolve(USER_ID, COMPANY_ID);

    expect(context).toEqual({ companyId: COMPANY_ID, regionId: REGION_ID });
    expect(Object.isFrozen(context)).toBe(true);
    expect(harness.prisma.company.findFirst).toHaveBeenCalledWith({
      where: { id: COMPANY_ID },
      select: { id: true, type: true, regionId: true, deletedAt: true },
    });
    expect(harness.prisma.companyMember.findFirst).toHaveBeenCalledWith({
      where: { companyId: COMPANY_ID, userId: USER_ID, status: 'active' },
      select: { id: true },
    });
  });

  it('canonicalizes mixed-case UUID inputs', async () => {
    await harness.resolver.resolve(USER_ID.toUpperCase(), COMPANY_ID.toUpperCase());

    expect(harness.prisma.company.findFirst).toHaveBeenCalledWith({
      where: { id: COMPANY_ID },
      select: { id: true, type: true, regionId: true, deletedAt: true },
    });
    expect(harness.prisma.companyMember.findFirst).toHaveBeenCalledWith({
      where: { companyId: COMPANY_ID, userId: USER_ID, status: 'active' },
      select: { id: true },
    });
  });

  it('rejects malformed UUID inputs before querying', async () => {
    await expect(harness.resolver.resolve('bad', COMPANY_ID)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    await expect(harness.resolver.resolve(USER_ID, 'bad')).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect(harness.prisma.company.findFirst).not.toHaveBeenCalled();
  });

  it.each([
    ['missing company', null],
    ['deleted company', { id: COMPANY_ID, type: 'store', regionId: REGION_ID, deletedAt: new Date() }],
  ])('rejects a %s with 404', async (_name, company) => {
    harness.prisma.company.findFirst.mockResolvedValue(company);

    await expect(harness.resolver.resolve(USER_ID, COMPANY_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(harness.prisma.companyMember.findFirst).not.toHaveBeenCalled();
  });

  it('rejects an inactive or missing membership with 403', async () => {
    harness.prisma.companyMember.findFirst.mockResolvedValue(null);

    await expect(harness.resolver.resolve(USER_ID, COMPANY_ID)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('rejects a non-store company with 403 for an active member', async () => {
    harness.prisma.company.findFirst.mockResolvedValue({
      id: COMPANY_ID,
      type: 'dealer',
      regionId: REGION_ID,
      deletedAt: null,
    });

    await expect(harness.resolver.resolve(USER_ID, COMPANY_ID)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('rejects a store company without regionId with 422', async () => {
    harness.prisma.company.findFirst.mockResolvedValue({
      id: COMPANY_ID,
      type: 'store',
      regionId: null,
      deletedAt: null,
    });

    await expect(harness.resolver.resolve(USER_ID, COMPANY_ID)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
  });

  it('does not use primaryUserId ownership as a membership bypass', async () => {
    harness.prisma.company.findFirst.mockResolvedValue({
      id: COMPANY_ID,
      type: 'store',
      regionId: REGION_ID,
      deletedAt: null,
      primaryUserId: USER_ID,
    });
    harness.prisma.companyMember.findFirst.mockResolvedValue(null);

    await expect(harness.resolver.resolve(USER_ID, COMPANY_ID)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('scopes membership lookup to the route company for multi-company users', async () => {
    const otherCompany = '44444444-4444-4444-8444-444444444444';
    harness.prisma.companyMember.findFirst.mockImplementation(
      async ({ where }: { where: { companyId?: string } }) =>
        where.companyId === COMPANY_ID ? { id: 'member-1' } : null,
    );

    await harness.resolver.resolve(USER_ID, COMPANY_ID);
    expect(harness.prisma.companyMember.findFirst).toHaveBeenLastCalledWith({
      where: { companyId: COMPANY_ID, userId: USER_ID, status: 'active' },
      select: { id: true },
    });
    await expect(harness.resolver.resolve(USER_ID, otherCompany)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
