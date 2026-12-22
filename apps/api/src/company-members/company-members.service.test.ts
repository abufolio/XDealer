import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { Prisma } from '../generated/prisma/client.js';
import type { CompanyMember } from '../generated/prisma/client.js';
import type { AdminMembershipGrantCleanup } from '../admin/admin.membership-grant-cleanup.js';
import type { AuthorizationProvider } from '../common/authorization.js';
import type { CompaniesService } from '../companies/companies.service.js';
import type { CompanyMembersRepository } from './company-members.repository.js';
import { CompanyMembersService } from './company-members.service.js';
import type { AddCompanyMemberDto } from './dto/add-company-member.dto.js';
import type { ListCompanyMembersQueryDto } from './dto/list-company-members-query.dto.js';

type MockRepository = {
  create: ReturnType<typeof vi.fn>;
  findMembership: ReturnType<typeof vi.fn>;
  findPageForCompany: ReturnType<typeof vi.fn>;
  findRoleById: ReturnType<typeof vi.fn>;
  findRoleByCode: ReturnType<typeof vi.fn>;
  transaction: ReturnType<typeof vi.fn>;
  markMembershipRemoved: ReturnType<typeof vi.fn>;
};

function makeRepository(): MockRepository {
  return {
    create: vi.fn(),
    findMembership: vi.fn(),
    findPageForCompany: vi.fn(),
    findRoleById: vi.fn(),
    findRoleByCode: vi.fn(),
    transaction: vi.fn(),
    markMembershipRemoved: vi.fn(),
  };
}

function makeCompanies(): { getCompany: ReturnType<typeof vi.fn> } {
  return {
    getCompany: vi
      .fn()
      .mockResolvedValue({ id: '33333333-3333-4333-8333-333333333333', primaryUserId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' }),
  };
}

function makeCleanup(): { revokeCompanyScopedGrants: ReturnType<typeof vi.fn> } {
  return { revokeCompanyScopedGrants: vi.fn().mockResolvedValue(0) };
}

describe('CompanyMembersService', () => {
  let repository: MockRepository;
  let companies: { getCompany: ReturnType<typeof vi.fn> };
  let cleanup: { revokeCompanyScopedGrants: ReturnType<typeof vi.fn> };
  let authorization: { authorize: ReturnType<typeof vi.fn> };
  let tx: { marker: string; $transaction: ReturnType<typeof vi.fn> };
  let service: CompanyMembersService;

  beforeEach(() => {
    repository = makeRepository();
    companies = makeCompanies();
    cleanup = makeCleanup();
    authorization = { authorize: vi.fn().mockReturnValue({ allowed: true }) };
    tx = { marker: 'caller-transaction', $transaction: vi.fn() };
    repository.transaction.mockImplementation(async (operation: (client: unknown) => Promise<unknown>) =>
      operation(tx),
    );
    service = new CompanyMembersService(
      repository as unknown as CompanyMembersRepository,
      companies as unknown as CompaniesService,
      cleanup as unknown as AdminMembershipGrantCleanup,
      authorization as unknown as AuthorizationProvider,
    );
  });

  it('adds a member when the company and role are valid', async () => {
    const created = { id: 'member-1' } as unknown as CompanyMember;
    repository.findRoleById.mockResolvedValue({ id: '66666666-6666-4666-8666-666666666666', scope: 'company' });
    repository.create.mockResolvedValue(created);

    const result = await service.addMember('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', {
      userId: '22222222-2222-4222-8222-222222222222',
      roleId: '66666666-6666-4666-8666-666666666666',
    } as AddCompanyMemberDto);

    expect(result).toBe(created);
    expect(companies.getCompany).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333');
    expect(repository.findRoleById).toHaveBeenCalledWith('66666666-6666-4666-8666-666666666666');
    expect(repository.create).toHaveBeenCalledOnce();
  });

  it('rejects an unknown or non-company role', async () => {
    repository.findRoleById.mockResolvedValue(null);

    await expect(
      service.addMember('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', {
        userId: '22222222-2222-4222-8222-222222222222',
        roleId: '66666666-6666-4666-8666-666666666666',
      } as AddCompanyMemberDto),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(repository.create).not.toHaveBeenCalled();
  });

  it('rejects a role with platform scope', async () => {
    repository.findRoleById.mockResolvedValue({ id: '66666666-6666-4666-8666-666666666666', scope: 'platform' });

    await expect(
      service.addMember('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', {
        userId: '22222222-2222-4222-8222-222222222222',
        roleId: '66666666-6666-4666-8666-666666666666',
      } as AddCompanyMemberDto),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(repository.create).not.toHaveBeenCalled();
  });

  it('maps a duplicate membership to 409', async () => {
    repository.findRoleById.mockResolvedValue({ id: '66666666-6666-4666-8666-666666666666', scope: 'company' });
    const error = new Prisma.PrismaClientKnownRequestError('duplicate', {
      code: 'P2002',
      clientVersion: '7.10.1',
    });
    repository.create.mockRejectedValue(error);

    await expect(
      service.addMember('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', {
        userId: '22222222-2222-4222-8222-222222222222',
        roleId: '66666666-6666-4666-8666-666666666666',
      } as AddCompanyMemberDto),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('maps a foreign key violation to 409', async () => {
    repository.findRoleById.mockResolvedValue({ id: '66666666-6666-4666-8666-666666666666', scope: 'company' });
    const error = new Prisma.PrismaClientKnownRequestError('foreign key', {
      code: 'P2003',
      clientVersion: '7.10.1',
    });
    repository.create.mockRejectedValue(error);

    await expect(
      service.addMember('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', {
        userId: '22222222-2222-4222-8222-222222222222',
        roleId: '66666666-6666-4666-8666-666666666666',
      } as AddCompanyMemberDto),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('maps a Prisma initialization error to 503', async () => {
    repository.findRoleById.mockResolvedValue({ id: '66666666-6666-4666-8666-666666666666', scope: 'company' });
    const error = new Prisma.PrismaClientInitializationError('down', '7.10.1');
    repository.create.mockRejectedValue(error);

    await expect(
      service.addMember('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', {
        userId: '22222222-2222-4222-8222-222222222222',
        roleId: '66666666-6666-4666-8666-666666666666',
      } as AddCompanyMemberDto),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('throws 404 when the company is outside the tenant', async () => {
    companies.getCompany.mockRejectedValue(new NotFoundException());

    await expect(
      service.addMember('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', {
        userId: '44444444-4444-4444-8444-444444444444',
        roleId: '66666666-6666-4666-8666-666666666666',
      } as AddCompanyMemberDto),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(repository.create).not.toHaveBeenCalled();
  });

  it('returns a paginated member list', async () => {
    const items = [{ id: 'member-1' }] as unknown as CompanyMember[];
    repository.findPageForCompany.mockResolvedValue({ items, total: 3 });

    const result = await service.listMembers('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', {
      page: 2,
      limit: 1,
    } as ListCompanyMembersQueryDto);

    expect(repository.findPageForCompany).toHaveBeenCalledWith('33333333-3333-4333-8333-333333333333', {
      skip: 1,
      take: 1,
    });
    expect(result).toEqual({
      data: items,
      meta: { page: 2, limit: 1, total: 3, totalPages: 3 },
    });
  });

  it('uses defaults and zero pages when the list is empty', async () => {
    repository.findPageForCompany.mockResolvedValue({ items: [], total: 0 });

    const result = await service.listMembers('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', {} as ListCompanyMembersQueryDto);

    expect(repository.findPageForCompany).toHaveBeenCalledWith('33333333-3333-4333-8333-333333333333', {
      skip: 0,
      take: 20,
    });
    expect(result.meta).toEqual({ page: 1, limit: 20, total: 0, totalPages: 0 });
  });

  it('caps the requested page size', async () => {
    repository.findPageForCompany.mockResolvedValue({ items: [], total: 0 });

    const result = await service.listMembers('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', {
      page: 1,
      limit: 1000,
    } as ListCompanyMembersQueryDto);

    expect(repository.findPageForCompany).toHaveBeenCalledWith('33333333-3333-4333-8333-333333333333', {
      skip: 0,
      take: 100,
    });
    expect(result.meta.limit).toBe(100);
  });

  it('throws 404 before listing members outside the tenant', async () => {
    companies.getCompany.mockRejectedValue(new NotFoundException());

    await expect(
      service.listMembers('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', {} as ListCompanyMembersQueryDto),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(repository.findPageForCompany).not.toHaveBeenCalled();
  });

  it('revokes membership and grants in one caller-owned transaction', async () => {
    const revoked = { id: 'member-1', status: 'removed' } as unknown as CompanyMember;
    repository.markMembershipRemoved.mockResolvedValue(revoked);
    cleanup.revokeCompanyScopedGrants.mockResolvedValue(2);

    const result = await service.revokeMembership('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111');

    expect(result).toBe(revoked);
    expect(companies.getCompany).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333');
    expect(repository.transaction).toHaveBeenCalledOnce();
    expect(repository.markMembershipRemoved).toHaveBeenCalledWith(
      tx,
      '33333333-3333-4333-8333-333333333333',
      '22222222-2222-4222-8222-222222222222',
    );
    expect(cleanup.revokeCompanyScopedGrants).toHaveBeenCalledWith(
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
      '11111111-1111-4111-8111-111111111111',
      tx,
    );
    expect(tx.$transaction).not.toHaveBeenCalled();
  });

  it('propagates an AdminModule cleanup failure so the transaction can roll back', async () => {
    const revoked = { id: 'member-1', status: 'removed' } as unknown as CompanyMember;
    const failure = new Error('grant cleanup failed');
    repository.markMembershipRemoved.mockResolvedValue(revoked);
    cleanup.revokeCompanyScopedGrants.mockRejectedValue(failure);

    await expect(
      service.revokeMembership('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111'),
    ).rejects.toBe(failure);

    expect(repository.transaction).toHaveBeenCalledOnce();
    expect(cleanup.revokeCompanyScopedGrants).toHaveBeenCalledOnce();
  });

  it('never calls AdminModule when the active membership is missing', async () => {
    repository.markMembershipRemoved.mockRejectedValue(new NotFoundException());

    await expect(
      service.revokeMembership('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111'),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(cleanup.revokeCompanyScopedGrants).not.toHaveBeenCalled();
  });

  it('throws 404 when revoking outside the tenant', async () => {
    companies.getCompany.mockRejectedValue(new NotFoundException());

    await expect(
      service.revokeMembership('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444'),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(repository.transaction).not.toHaveBeenCalled();
    expect(cleanup.revokeCompanyScopedGrants).not.toHaveBeenCalled();
  });

  it('maps a revoke failure to 404', async () => {
    repository.transaction.mockRejectedValue(new NotFoundException());
    repository.markMembershipRemoved.mockRejectedValue(new NotFoundException());

    await expect(
      service.revokeMembership('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('owner membership role selection', () => {
    it.each([
      ['dealer', 'dealer_owner'],
      ['store', 'store'],
    ] as const)('uses the documented role for %s companies', async (companyType, roleCode) => {
      repository.findRoleByCode.mockResolvedValue({
        id: '66666666-6666-4666-8666-666666666666',
        scope: 'company',
      });
      repository.findMembership.mockResolvedValue(null);
      repository.create.mockResolvedValue({ id: 'member-1' });

      await service.provisionOwnerMembership(
        tx as never,
        '33333333-3333-4333-8333-333333333333',
        '22222222-2222-4222-8222-222222222222',
        companyType,
      );

      expect(repository.findRoleByCode).toHaveBeenCalledWith(roleCode, tx);
      expect(repository.create).toHaveBeenCalledOnce();
    });

    it('fails closed for distributor companies with no documented owner role', async () => {
      await expect(
        service.provisionOwnerMembership(
          tx as never,
          '33333333-3333-4333-8333-333333333333',
          '22222222-2222-4222-8222-222222222222',
          'distributor' as never,
        ),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(repository.findRoleByCode).not.toHaveBeenCalled();
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('rejects a missing or non-company role and does not create membership', async () => {
      repository.findRoleByCode.mockResolvedValue({
        id: '66666666-6666-4666-8666-666666666666',
        scope: 'platform',
      });
      await expect(
        service.provisionOwnerMembership(
          tx as never,
          '33333333-3333-4333-8333-333333333333',
          '22222222-2222-4222-8222-222222222222',
          'store' as never,
        ),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(repository.create).not.toHaveBeenCalled();
    });
  });

  describe('fail-closed membership mutation authorization (H-1)', () => {
    function serviceWithoutProvider(): CompanyMembersService {
      return new CompanyMembersService(
        repository as unknown as CompanyMembersRepository,
        companies as unknown as CompaniesService,
        cleanup as unknown as AdminMembershipGrantCleanup,
      );
    }

    const mutationCalls: readonly [string, (target: CompanyMembersService) => Promise<unknown>][] = [
      [
        'addMember',
        (target) =>
          target.addMember('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', {
            userId: '22222222-2222-4222-8222-222222222222',
            roleId: '66666666-6666-4666-8666-666666666666',
          } as AddCompanyMemberDto),
      ],
      ['revokeMembership', (target) => target.revokeMembership('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111')],
    ];

    it.each(mutationCalls)('%s fails closed without an authorization provider', async (_name, call) => {
      const closed = serviceWithoutProvider();

      await expect(call(closed)).rejects.toBeInstanceOf(ForbiddenException);

      expect(companies.getCompany).not.toHaveBeenCalled();
      expect(repository.create).not.toHaveBeenCalled();
      expect(repository.findRoleById).not.toHaveBeenCalled();
      expect(repository.transaction).not.toHaveBeenCalled();
      expect(repository.markMembershipRemoved).not.toHaveBeenCalled();
      expect(cleanup.revokeCompanyScopedGrants).not.toHaveBeenCalled();
    });

    it.each(mutationCalls)('%s is denied when the provider denies staff management', async (_name, call) => {
      authorization.authorize.mockReturnValue({ allowed: false });

      await expect(call(service)).rejects.toBeInstanceOf(ForbiddenException);

      expect(companies.getCompany).not.toHaveBeenCalled();
      expect(repository.create).not.toHaveBeenCalled();
      expect(repository.transaction).not.toHaveBeenCalled();
      expect(cleanup.revokeCompanyScopedGrants).not.toHaveBeenCalled();
    });

    it.each(mutationCalls)('%s is denied when authorization cannot be verified', async (_name, call) => {
      authorization.authorize
        .mockReturnValueOnce(undefined)
        .mockRejectedValueOnce(new Error('authorization service down'));

      await expect(call(service)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(call(service)).rejects.toBeInstanceOf(ForbiddenException);

      expect(companies.getCompany).not.toHaveBeenCalled();
      expect(repository.transaction).not.toHaveBeenCalled();
      expect(cleanup.revokeCompanyScopedGrants).not.toHaveBeenCalled();
    });

    it('requests dealer:staff_manage with the company scope for both mutations', async () => {
      repository.findRoleById.mockResolvedValue({ id: '66666666-6666-4666-8666-666666666666', scope: 'company' });
      repository.create.mockResolvedValue({ id: 'member-1' } as unknown as CompanyMember);
      repository.markMembershipRemoved.mockResolvedValue({
        id: 'member-1',
        status: 'removed',
      } as unknown as CompanyMember);

      await service.addMember('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', {
        userId: '22222222-2222-4222-8222-222222222222',
        roleId: '66666666-6666-4666-8666-666666666666',
      } as AddCompanyMemberDto);
      await service.revokeMembership('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111');

      expect(authorization.authorize).toHaveBeenCalledTimes(2);
      expect(authorization.authorize).toHaveBeenNthCalledWith(1, {
        actorUserId: '11111111-1111-4111-8111-111111111111',
        permission: 'dealer:staff_manage',
        companyId: '33333333-3333-4333-8333-333333333333',
      });
      expect(authorization.authorize).toHaveBeenNthCalledWith(2, {
        actorUserId: '11111111-1111-4111-8111-111111111111',
        permission: 'dealer:staff_manage',
        companyId: '33333333-3333-4333-8333-333333333333',
      });
    });

    it('protects the company primary owner from removal', async () => {
      await expect(
        service.revokeMembership('33333333-3333-4333-8333-333333333333', 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', '11111111-1111-4111-8111-111111111111'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(companies.getCompany).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333');
      expect(repository.transaction).not.toHaveBeenCalled();
      expect(repository.markMembershipRemoved).not.toHaveBeenCalled();
      expect(cleanup.revokeCompanyScopedGrants).not.toHaveBeenCalled();
    });

    it('does not require staff management authorization for listing', async () => {
      repository.findPageForCompany.mockResolvedValue({ items: [], total: 0 });
      const closed = serviceWithoutProvider();

      await expect(
        closed.listMembers('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', {} as ListCompanyMembersQueryDto),
      ).resolves.toMatchObject({ data: [] });

      expect(authorization.authorize).not.toHaveBeenCalled();
    });

    it('keeps membership removal, grant cleanup and audit in one non-nested transaction', async () => {
      const revoked = { id: 'member-1', status: 'removed' } as unknown as CompanyMember;
      repository.markMembershipRemoved.mockResolvedValue(revoked);
      cleanup.revokeCompanyScopedGrants.mockResolvedValue(1);

      await service.revokeMembership('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111');

      expect(repository.transaction).toHaveBeenCalledOnce();
      expect(companies.getCompany).toHaveBeenCalledOnce();
      expect(repository.markMembershipRemoved).toHaveBeenCalledOnce();
      expect(cleanup.revokeCompanyScopedGrants).toHaveBeenCalledOnce();
      expect(cleanup.revokeCompanyScopedGrants).toHaveBeenCalledWith(
        '22222222-2222-4222-8222-222222222222',
        '33333333-3333-4333-8333-333333333333',
        '11111111-1111-4111-8111-111111111111',
        tx,
      );
      expect(tx.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('UUID canonicalization and owner protection (B3-R1 H-A)', () => {
    const OWNER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const COMPANY_ID = '33333333-3333-4333-8333-333333333333';
    const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
    const USER_ID = '22222222-2222-4222-8222-222222222222';

    it.each([
      ['lowercase', OWNER_ID],
      ['uppercase', OWNER_ID.toUpperCase()],
      ['mixed-case', 'AaAaAaAa-BbBb-4cCc-8dDd-EeEeEeEeEeEe'],
    ])('protects the primary owner from removal with a %s UUID', async (_name, ownerId) => {
      await expect(
        service.revokeMembership(COMPANY_ID, ownerId, ACTOR_ID),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(repository.transaction).not.toHaveBeenCalled();
      expect(repository.markMembershipRemoved).not.toHaveBeenCalled();
      expect(cleanup.revokeCompanyScopedGrants).not.toHaveBeenCalled();
    });

    it('canonicalizes an uppercase target user and uppercase company UUID during removal', async () => {
      const targetUserUpper = 'BBBBBBBB-CCCC-4DDD-8EEE-FFFFFFFFFFFF';
      const companyUpper = 'CCCCCCCC-DDDD-4EEE-8FFF-AAAAAAAAAAAA';
      const actorUpper = 'DDDDDDDD-EEEE-4FFF-8AAA-BBBBBBBBBBBB';
      const revoked = { id: 'member-1', status: 'removed' } as unknown as CompanyMember;
      repository.markMembershipRemoved.mockResolvedValue(revoked);
      cleanup.revokeCompanyScopedGrants.mockResolvedValue(2);

      const result = await service.revokeMembership(
        companyUpper,
        targetUserUpper,
        actorUpper,
      );

      expect(result).toBe(revoked);
      expect(authorization.authorize).toHaveBeenCalledWith({
        actorUserId: actorUpper.toLowerCase(),
        permission: 'dealer:staff_manage',
        companyId: companyUpper.toLowerCase(),
      });
      expect(companies.getCompany).toHaveBeenCalledWith(
        actorUpper.toLowerCase(),
        companyUpper.toLowerCase(),
      );
      expect(repository.markMembershipRemoved).toHaveBeenCalledWith(
        tx,
        companyUpper.toLowerCase(),
        targetUserUpper.toLowerCase(),
      );
      expect(cleanup.revokeCompanyScopedGrants).toHaveBeenCalledWith(
        targetUserUpper.toLowerCase(),
        companyUpper.toLowerCase(),
        actorUpper.toLowerCase(),
        tx,
      );
    });

    it('canonicalizes mixed-case userId and companyId together before cleanup', async () => {
      const mixedUser = 'bBbBbBbB-CcCc-4dDd-8eEe-FfFfFfFfFfFf';
      const mixedCompany = 'cCcCcCcC-dDdD-4eEe-8fFf-AaAaAaAaAaAa';
      const mixedActor = 'dDdDdDdD-eEeE-4fFf-8aAa-BbBbBbBbBbBb';
      const revoked = { id: 'member-1', status: 'removed' } as unknown as CompanyMember;
      repository.markMembershipRemoved.mockResolvedValue(revoked);
      cleanup.revokeCompanyScopedGrants.mockResolvedValue(2);

      await service.revokeMembership(mixedCompany, mixedUser, mixedActor);

      const canonicalUser = mixedUser.toLowerCase();
      const canonicalCompany = mixedCompany.toLowerCase();
      const canonicalActor = mixedActor.toLowerCase();
      expect(repository.markMembershipRemoved).toHaveBeenCalledWith(
        tx,
        canonicalCompany,
        canonicalUser,
      );
      expect(cleanup.revokeCompanyScopedGrants).toHaveBeenCalledWith(
        canonicalUser,
        canonicalCompany,
        canonicalActor,
        tx,
      );
    });

    it('rejects malformed UUIDs at the service boundary', async () => {
      await expect(
        service.revokeMembership('not-a-uuid', USER_ID, ACTOR_ID),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      await expect(
        service.revokeMembership(COMPANY_ID, 'not-a-uuid', ACTOR_ID),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      await expect(
        service.revokeMembership(COMPANY_ID, USER_ID, 'not-a-uuid'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      await expect(
        service.addMember(COMPANY_ID, ACTOR_ID, {
          userId: 'not-a-uuid',
          roleId: '66666666-6666-4666-8666-666666666666',
        } as AddCompanyMemberDto),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      await expect(
        service.listMembers('not-a-uuid', ACTOR_ID, {} as ListCompanyMembersQueryDto),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(companies.getCompany).not.toHaveBeenCalled();
      expect(repository.transaction).not.toHaveBeenCalled();
      expect(repository.create).not.toHaveBeenCalled();
      expect(cleanup.revokeCompanyScopedGrants).not.toHaveBeenCalled();
    });
  });
});
