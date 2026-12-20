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
import type { AdminService } from '../admin/admin.service.js';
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
  transaction: ReturnType<typeof vi.fn>;
  markMembershipRemoved: ReturnType<typeof vi.fn>;
};

function makeRepository(): MockRepository {
  return {
    create: vi.fn(),
    findMembership: vi.fn(),
    findPageForCompany: vi.fn(),
    findRoleById: vi.fn(),
    transaction: vi.fn(),
    markMembershipRemoved: vi.fn(),
  };
}

function makeCompanies(): { getCompany: ReturnType<typeof vi.fn> } {
  return {
    getCompany: vi
      .fn()
      .mockResolvedValue({ id: 'company-1', primaryUserId: 'owner-1' }),
  };
}

function makeAdmin(): { revokeCompanyScopedGrants: ReturnType<typeof vi.fn> } {
  return { revokeCompanyScopedGrants: vi.fn().mockResolvedValue(0) };
}

describe('CompanyMembersService', () => {
  let repository: MockRepository;
  let companies: { getCompany: ReturnType<typeof vi.fn> };
  let admin: { revokeCompanyScopedGrants: ReturnType<typeof vi.fn> };
  let authorization: { authorize: ReturnType<typeof vi.fn> };
  let tx: { marker: string; $transaction: ReturnType<typeof vi.fn> };
  let service: CompanyMembersService;

  beforeEach(() => {
    repository = makeRepository();
    companies = makeCompanies();
    admin = makeAdmin();
    authorization = { authorize: vi.fn().mockReturnValue({ allowed: true }) };
    tx = { marker: 'caller-transaction', $transaction: vi.fn() };
    repository.transaction.mockImplementation(async (operation: (client: unknown) => Promise<unknown>) =>
      operation(tx),
    );
    service = new CompanyMembersService(
      repository as unknown as CompanyMembersRepository,
      companies as unknown as CompaniesService,
      admin as unknown as AdminService,
      authorization as unknown as AuthorizationProvider,
    );
  });

  it('adds a member when the company and role are valid', async () => {
    const created = { id: 'member-1' } as unknown as CompanyMember;
    repository.findRoleById.mockResolvedValue({ id: 'role-1', scope: 'company' });
    repository.create.mockResolvedValue(created);

    const result = await service.addMember('company-1', 'user-1', {
      userId: 'user-2',
      roleId: 'role-1',
    } as AddCompanyMemberDto);

    expect(result).toBe(created);
    expect(companies.getCompany).toHaveBeenCalledWith('user-1', 'company-1');
    expect(repository.findRoleById).toHaveBeenCalledWith('role-1');
    expect(repository.create).toHaveBeenCalledOnce();
  });

  it('rejects an unknown or non-company role', async () => {
    repository.findRoleById.mockResolvedValue(null);

    await expect(
      service.addMember('company-1', 'user-1', {
        userId: 'user-2',
        roleId: 'role-1',
      } as AddCompanyMemberDto),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(repository.create).not.toHaveBeenCalled();
  });

  it('rejects a role with platform scope', async () => {
    repository.findRoleById.mockResolvedValue({ id: 'role-1', scope: 'platform' });

    await expect(
      service.addMember('company-1', 'user-1', {
        userId: 'user-2',
        roleId: 'role-1',
      } as AddCompanyMemberDto),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(repository.create).not.toHaveBeenCalled();
  });

  it('maps a duplicate membership to 409', async () => {
    repository.findRoleById.mockResolvedValue({ id: 'role-1', scope: 'company' });
    const error = new Prisma.PrismaClientKnownRequestError('duplicate', {
      code: 'P2002',
      clientVersion: '7.10.1',
    });
    repository.create.mockRejectedValue(error);

    await expect(
      service.addMember('company-1', 'user-1', {
        userId: 'user-2',
        roleId: 'role-1',
      } as AddCompanyMemberDto),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('maps a foreign key violation to 409', async () => {
    repository.findRoleById.mockResolvedValue({ id: 'role-1', scope: 'company' });
    const error = new Prisma.PrismaClientKnownRequestError('foreign key', {
      code: 'P2003',
      clientVersion: '7.10.1',
    });
    repository.create.mockRejectedValue(error);

    await expect(
      service.addMember('company-1', 'user-1', {
        userId: 'user-2',
        roleId: 'role-1',
      } as AddCompanyMemberDto),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('maps a Prisma initialization error to 503', async () => {
    repository.findRoleById.mockResolvedValue({ id: 'role-1', scope: 'company' });
    const error = new Prisma.PrismaClientInitializationError('down', '7.10.1');
    repository.create.mockRejectedValue(error);

    await expect(
      service.addMember('company-1', 'user-1', {
        userId: 'user-2',
        roleId: 'role-1',
      } as AddCompanyMemberDto),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('throws 404 when the company is outside the tenant', async () => {
    companies.getCompany.mockRejectedValue(new NotFoundException());

    await expect(
      service.addMember('company-1', 'user-2', {
        userId: 'user-3',
        roleId: 'role-1',
      } as AddCompanyMemberDto),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(repository.create).not.toHaveBeenCalled();
  });

  it('returns a paginated member list', async () => {
    const items = [{ id: 'member-1' }] as unknown as CompanyMember[];
    repository.findPageForCompany.mockResolvedValue({ items, total: 3 });

    const result = await service.listMembers('company-1', 'user-1', {
      page: 2,
      limit: 1,
    } as ListCompanyMembersQueryDto);

    expect(repository.findPageForCompany).toHaveBeenCalledWith('company-1', {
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

    const result = await service.listMembers('company-1', 'user-1', {} as ListCompanyMembersQueryDto);

    expect(repository.findPageForCompany).toHaveBeenCalledWith('company-1', {
      skip: 0,
      take: 20,
    });
    expect(result.meta).toEqual({ page: 1, limit: 20, total: 0, totalPages: 0 });
  });

  it('caps the requested page size', async () => {
    repository.findPageForCompany.mockResolvedValue({ items: [], total: 0 });

    const result = await service.listMembers('company-1', 'user-1', {
      page: 1,
      limit: 1000,
    } as ListCompanyMembersQueryDto);

    expect(repository.findPageForCompany).toHaveBeenCalledWith('company-1', {
      skip: 0,
      take: 100,
    });
    expect(result.meta.limit).toBe(100);
  });

  it('throws 404 before listing members outside the tenant', async () => {
    companies.getCompany.mockRejectedValue(new NotFoundException());

    await expect(
      service.listMembers('company-1', 'user-2', {} as ListCompanyMembersQueryDto),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(repository.findPageForCompany).not.toHaveBeenCalled();
  });

  it('revokes membership and grants in one caller-owned transaction', async () => {
    const revoked = { id: 'member-1', status: 'removed' } as unknown as CompanyMember;
    repository.markMembershipRemoved.mockResolvedValue(revoked);
    admin.revokeCompanyScopedGrants.mockResolvedValue(2);

    const result = await service.revokeMembership('company-1', 'user-2', 'user-1');

    expect(result).toBe(revoked);
    expect(companies.getCompany).toHaveBeenCalledWith('user-1', 'company-1');
    expect(repository.transaction).toHaveBeenCalledOnce();
    expect(repository.markMembershipRemoved).toHaveBeenCalledWith(
      tx,
      'company-1',
      'user-2',
    );
    expect(admin.revokeCompanyScopedGrants).toHaveBeenCalledWith(
      'user-2',
      'company-1',
      'user-1',
      tx,
    );
    expect(tx.$transaction).not.toHaveBeenCalled();
  });

  it('propagates an AdminModule cleanup failure so the transaction can roll back', async () => {
    const revoked = { id: 'member-1', status: 'removed' } as unknown as CompanyMember;
    const failure = new Error('grant cleanup failed');
    repository.markMembershipRemoved.mockResolvedValue(revoked);
    admin.revokeCompanyScopedGrants.mockRejectedValue(failure);

    await expect(
      service.revokeMembership('company-1', 'user-2', 'user-1'),
    ).rejects.toBe(failure);

    expect(repository.transaction).toHaveBeenCalledOnce();
    expect(admin.revokeCompanyScopedGrants).toHaveBeenCalledOnce();
  });

  it('never calls AdminModule when the active membership is missing', async () => {
    repository.markMembershipRemoved.mockRejectedValue(new NotFoundException());

    await expect(
      service.revokeMembership('company-1', 'user-2', 'user-1'),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(admin.revokeCompanyScopedGrants).not.toHaveBeenCalled();
  });

  it('throws 404 when revoking outside the tenant', async () => {
    companies.getCompany.mockRejectedValue(new NotFoundException());

    await expect(
      service.revokeMembership('company-1', 'user-2', 'user-3'),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(repository.transaction).not.toHaveBeenCalled();
    expect(admin.revokeCompanyScopedGrants).not.toHaveBeenCalled();
  });

  it('maps a revoke failure to 404', async () => {
    repository.transaction.mockRejectedValue(new NotFoundException());
    repository.markMembershipRemoved.mockRejectedValue(new NotFoundException());

    await expect(
      service.revokeMembership('company-1', 'user-2', 'user-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('fail-closed membership mutation authorization (H-1)', () => {
    function serviceWithoutProvider(): CompanyMembersService {
      return new CompanyMembersService(
        repository as unknown as CompanyMembersRepository,
        companies as unknown as CompaniesService,
        admin as unknown as AdminService,
      );
    }

    const mutationCalls: readonly [string, (target: CompanyMembersService) => Promise<unknown>][] = [
      [
        'addMember',
        (target) =>
          target.addMember('company-1', 'user-1', {
            userId: 'user-2',
            roleId: 'role-1',
          } as AddCompanyMemberDto),
      ],
      ['revokeMembership', (target) => target.revokeMembership('company-1', 'user-2', 'user-1')],
    ];

    it.each(mutationCalls)('%s fails closed without an authorization provider', async (_name, call) => {
      const closed = serviceWithoutProvider();

      await expect(call(closed)).rejects.toBeInstanceOf(ForbiddenException);

      expect(companies.getCompany).not.toHaveBeenCalled();
      expect(repository.create).not.toHaveBeenCalled();
      expect(repository.findRoleById).not.toHaveBeenCalled();
      expect(repository.transaction).not.toHaveBeenCalled();
      expect(repository.markMembershipRemoved).not.toHaveBeenCalled();
      expect(admin.revokeCompanyScopedGrants).not.toHaveBeenCalled();
    });

    it.each(mutationCalls)('%s is denied when the provider denies staff management', async (_name, call) => {
      authorization.authorize.mockReturnValue({ allowed: false });

      await expect(call(service)).rejects.toBeInstanceOf(ForbiddenException);

      expect(companies.getCompany).not.toHaveBeenCalled();
      expect(repository.create).not.toHaveBeenCalled();
      expect(repository.transaction).not.toHaveBeenCalled();
      expect(admin.revokeCompanyScopedGrants).not.toHaveBeenCalled();
    });

    it.each(mutationCalls)('%s is denied when authorization cannot be verified', async (_name, call) => {
      authorization.authorize
        .mockReturnValueOnce(undefined)
        .mockRejectedValueOnce(new Error('authorization service down'));

      await expect(call(service)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(call(service)).rejects.toBeInstanceOf(ForbiddenException);

      expect(companies.getCompany).not.toHaveBeenCalled();
      expect(repository.transaction).not.toHaveBeenCalled();
      expect(admin.revokeCompanyScopedGrants).not.toHaveBeenCalled();
    });

    it('requests dealer:staff_manage with the company scope for both mutations', async () => {
      repository.findRoleById.mockResolvedValue({ id: 'role-1', scope: 'company' });
      repository.create.mockResolvedValue({ id: 'member-1' } as unknown as CompanyMember);
      repository.markMembershipRemoved.mockResolvedValue({
        id: 'member-1',
        status: 'removed',
      } as unknown as CompanyMember);

      await service.addMember('company-1', 'user-1', {
        userId: 'user-2',
        roleId: 'role-1',
      } as AddCompanyMemberDto);
      await service.revokeMembership('company-1', 'user-2', 'user-1');

      expect(authorization.authorize).toHaveBeenCalledTimes(2);
      expect(authorization.authorize).toHaveBeenNthCalledWith(1, {
        actorUserId: 'user-1',
        permission: 'dealer:staff_manage',
        companyId: 'company-1',
      });
      expect(authorization.authorize).toHaveBeenNthCalledWith(2, {
        actorUserId: 'user-1',
        permission: 'dealer:staff_manage',
        companyId: 'company-1',
      });
    });

    it('protects the company primary owner from removal', async () => {
      await expect(
        service.revokeMembership('company-1', 'owner-1', 'user-1'),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      expect(companies.getCompany).toHaveBeenCalledWith('user-1', 'company-1');
      expect(repository.transaction).not.toHaveBeenCalled();
      expect(repository.markMembershipRemoved).not.toHaveBeenCalled();
      expect(admin.revokeCompanyScopedGrants).not.toHaveBeenCalled();
    });

    it('does not require staff management authorization for listing', async () => {
      repository.findPageForCompany.mockResolvedValue({ items: [], total: 0 });
      const closed = serviceWithoutProvider();

      await expect(
        closed.listMembers('company-1', 'user-1', {} as ListCompanyMembersQueryDto),
      ).resolves.toMatchObject({ data: [] });

      expect(authorization.authorize).not.toHaveBeenCalled();
    });

    it('keeps membership removal, grant cleanup and audit in one non-nested transaction', async () => {
      const revoked = { id: 'member-1', status: 'removed' } as unknown as CompanyMember;
      repository.markMembershipRemoved.mockResolvedValue(revoked);
      admin.revokeCompanyScopedGrants.mockResolvedValue(1);

      await service.revokeMembership('company-1', 'user-2', 'user-1');

      expect(repository.transaction).toHaveBeenCalledOnce();
      expect(companies.getCompany).toHaveBeenCalledOnce();
      expect(repository.markMembershipRemoved).toHaveBeenCalledOnce();
      expect(admin.revokeCompanyScopedGrants).toHaveBeenCalledOnce();
      expect(admin.revokeCompanyScopedGrants).toHaveBeenCalledWith(
        'user-2',
        'company-1',
        'user-1',
        tx,
      );
      expect(tx.$transaction).not.toHaveBeenCalled();
    });
  });
});
