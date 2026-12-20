import { randomUUID } from 'node:crypto';

import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { MemberStatus, RoleScope } from '../generated/prisma/enums.js';
import { Prisma } from '../generated/prisma/client.js';
import type { CompanyMember } from '../generated/prisma/client.js';

import { AdminService } from '../admin/admin.service.js';
import { CompaniesService } from '../companies/companies.service.js';
import { CompanyMembersRepository } from './company-members.repository.js';
import {
  DEFAULT_MEMBER_LIMIT,
  DEFAULT_MEMBER_PAGE,
  MAX_MEMBER_LIMIT,
} from './dto/list-company-members-query.dto.js';
import type { ListCompanyMembersQueryDto } from './dto/list-company-members-query.dto.js';
import type { AddCompanyMemberDto } from './dto/add-company-member.dto.js';
import type { CompanyMemberListEnvelope } from './company-members.types.js';

function mapPersistenceError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002' || error.code === 'P2003') {
      throw new ConflictException();
    }
    if (error.code === 'P2025') {
      throw new NotFoundException();
    }
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    throw new ServiceUnavailableException();
  }
  throw error;
}

async function persist<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    mapPersistenceError(error);
  }
}

@Injectable()
export class CompanyMembersService {
  constructor(
    @Inject(CompanyMembersRepository)
    private readonly repository: CompanyMembersRepository,
    @Inject(CompaniesService) private readonly companies: CompaniesService,
    @Inject(AdminService) private readonly admin: AdminService,
  ) {}

  async addMember(
    companyId: string,
    actorUserId: string,
    input: AddCompanyMemberDto,
  ): Promise<CompanyMember> {
    // Tenant boundary: the actor must be able to read the company.
    await this.companies.getCompany(actorUserId, companyId);

    const role = await persist(() => this.repository.findRoleById(input.roleId));
    if (role === null || role.scope !== RoleScope.company) {
      throw new UnprocessableEntityException();
    }

    const data: Prisma.CompanyMemberUncheckedCreateInput = {
      id: randomUUID(),
      companyId,
      userId: input.userId,
      roleId: input.roleId,
      status: MemberStatus.active,
      invitedBy: actorUserId,
    };

    return persist(() => this.repository.create(data));
  }

  async listMembers(
    companyId: string,
    actorUserId: string,
    query: ListCompanyMembersQueryDto,
  ): Promise<CompanyMemberListEnvelope> {
    await this.companies.getCompany(actorUserId, companyId);

    const page = query.page ?? DEFAULT_MEMBER_PAGE;
    const limit = query.limit ?? DEFAULT_MEMBER_LIMIT;
    const safeLimit = Math.min(limit, MAX_MEMBER_LIMIT);

    const { items, total } = await persist(() =>
      this.repository.findPageForCompany(companyId, {
        skip: (page - 1) * safeLimit,
        take: safeLimit,
      }),
    );

    return {
      data: items,
      meta: {
        page,
        limit: safeLimit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / safeLimit),
      },
    };
  }

  async revokeMembership(
    companyId: string,
    userId: string,
    actorUserId: string,
  ): Promise<CompanyMember> {
    await this.companies.getCompany(actorUserId, companyId);

    return persist(() =>
      this.repository.transaction(async (tx) => {
        const member = await this.repository.markMembershipRemoved(tx, companyId, userId);
        await this.admin.revokeCompanyScopedGrants(userId, companyId, actorUserId, tx);
        return member;
      }),
    );
  }
}