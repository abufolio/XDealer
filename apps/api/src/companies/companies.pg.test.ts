import 'reflect-metadata';

import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describe, beforeAll, afterAll, beforeEach, it, expect, vi } from 'vitest';

import { CompaniesService } from './companies.service.js';
import { CompaniesRepository } from './companies.repository.js';
import { CompanyMembersService } from '../company-members/company-members.service.js';
import { CompanyMembersRepository } from '../company-members/company-members.repository.js';
import { MemberStatus, RoleScope, CompanyType, CompanyStatus } from '../generated/prisma/enums.js';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

function makeClient(): PrismaClient {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 4 });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

const USER_ID = '22222222-2222-4222-8222-222222222222';
const ROLE_ID = '66666666-6666-4666-8666-666666666666';

describe('company owner membership provisioning PostgreSQL integration', () => {
  let prisma: PrismaClient;
  let companiesRepository: CompaniesRepository;
  let companyMembersRepository: CompanyMembersRepository;
  let companiesService: CompaniesService;

  beforeAll(async () => {
    prisma = makeClient();
    companiesRepository = new CompaniesRepository(prisma as never);
    companyMembersRepository = new CompanyMembersRepository(prisma as never);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "company_members", "companies", "users", "roles" CASCADE',
    );
    await prisma.user.create({
      data: { id: USER_ID, phone: '+998900000001', fullName: 'Owner', status: 'active' },
    });
    const cleanup = { revokeCompanyScopedGrants: vi.fn().mockResolvedValue(0) };
    const provisioner = new CompanyMembersService(
      companyMembersRepository as never,
      {} as never,
      cleanup as never,
    );
    companiesService = new CompaniesService(companiesRepository as never);
    companiesService.setOwnerMembershipProvisioner(provisioner as never);
  });

  it('creates an active owner membership when a company is created', async () => {
    await prisma.role.create({
      data: { id: ROLE_ID, code: 'dealer_owner', name: 'Dealer Owner', scope: RoleScope.company },
    });
    const company = await companiesService.createCompany(USER_ID, {
      type: CompanyType.dealer,
      name: 'Dealer Co',
      stir: '123456789',
    } as any);
    const members = await prisma.companyMember.findMany({ where: { companyId: company.id } });
    expect(members).toHaveLength(1);
    expect(members[0]!.userId).toBe(USER_ID);
    expect(members[0]!.status).toBe(MemberStatus.active);
    const role = await prisma.role.findUnique({ where: { id: members[0]!.roleId } });
    expect(role?.code).toBe('dealer_owner');
  });

  it('rolls back company creation when owner membership provisioning fails', async () => {
    await expect(
      companiesService.createCompany(USER_ID, {
        type: CompanyType.store,
        name: 'Store Co',
      } as any),
    ).rejects.toBeTruthy();
    const companyCount = await prisma.company.count();
    const memberCount = await prisma.companyMember.count();
    expect(companyCount).toBe(0);
    expect(memberCount).toBe(0);
  });

  it('uses the documented store role for a store company owner', async () => {
    await prisma.role.create({
      data: { id: ROLE_ID, code: 'store', name: 'Store', scope: RoleScope.company },
    });
    const company = await companiesService.createCompany(USER_ID, {
      type: CompanyType.store,
      name: 'Store Co',
    } as any);
    const members = await prisma.companyMember.findMany({ where: { companyId: company.id } });
    expect(members).toHaveLength(1);
    expect(members[0]!.status).toBe(MemberStatus.active);
    const role = await prisma.role.findUnique({ where: { id: members[0]!.roleId } });
    expect(role?.code).toBe('store');
  });

  it('fails closed when only the dealer_owner role exists for a store company', async () => {
    await prisma.role.create({
      data: { id: ROLE_ID, code: 'dealer_owner', name: 'Dealer Owner', scope: RoleScope.company },
    });
    await expect(
      companiesService.createCompany(USER_ID, {
        type: CompanyType.store,
        name: 'Store Co',
      } as any),
    ).rejects.toBeTruthy();
    expect(await prisma.company.count()).toBe(0);
    expect(await prisma.companyMember.count()).toBe(0);
  });

  it('fails closed for distributor companies with no documented owner role', async () => {
    await expect(
      companiesService.createCompany(USER_ID, {
        type: CompanyType.distributor,
        name: 'Distributor Co',
      } as any),
    ).rejects.toBeTruthy();
    expect(await prisma.company.count()).toBe(0);
    expect(await prisma.companyMember.count()).toBe(0);
  });

  it('does not create duplicate owner membership on repeated provisioning', async () => {
    await prisma.role.create({
      data: { id: ROLE_ID, code: 'store', name: 'Store', scope: RoleScope.company },
    });
    const company = await companiesService.createCompany(USER_ID, {
      type: CompanyType.store,
      name: 'Store Co',
    } as any);
    const provisioner = new CompanyMembersService(
      companyMembersRepository as never,
      {} as never,
      { revokeCompanyScopedGrants: vi.fn() } as never,
    );
    await prisma.$transaction(async (tx) => {
      await provisioner.provisionOwnerMembership(
        tx as never,
        company.id,
        USER_ID,
        CompanyType.store,
      );
    });
    const count = await prisma.companyMember.count({ where: { companyId: company.id, userId: USER_ID } });
    expect(count).toBe(1);
  });
});
