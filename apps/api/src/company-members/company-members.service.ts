import { randomUUID } from 'node:crypto';

import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { MemberStatus, RoleScope } from '../generated/prisma/enums.js';
import { Prisma } from '../generated/prisma/client.js';
import type { CompanyMember } from '../generated/prisma/client.js';

import { AdminService } from '../admin/admin.service.js';
import {
  AUTHORIZATION_PROVIDER,
  requireAuthorization,
  type AuthorizationProvider,
} from '../common/authorization.js';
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

/**
 * Documented permission for staff invite/remove (MODULES.md §4,
 * USER_ROLES_AND_PERMISSIONS.md §2).
 */
const STAFF_MANAGE_PERMISSION = 'dealer:staff_manage';

@Injectable()
export class CompanyMembersService {
  constructor(
    @Inject(CompanyMembersRepository)
    private readonly repository: CompanyMembersRepository,
    @Inject(CompaniesService) private readonly companies: CompaniesService,
    @Inject(AdminService) private readonly admin: AdminService,
    @Optional()
    @Inject(AUTHORIZATION_PROVIDER)
    private readonly authorization?: AuthorizationProvider,
  ) {}

  /**
   * Membership mutation (Task 02.48-B2, H-1).
   *
   * Company read access alone never authorizes a mutation. The actor must pass
   * the fail-closed `dealer:staff_manage` authorization check. No production
   * authorization provider is registered yet, so this endpoint fails closed
   * with 403 until the auth/permission layer exists.
   */
  async addMember(
    companyId: string,
    actorUserId: string,
    input: AddCompanyMemberDto,
  ): Promise<CompanyMember> {
    await requireAuthorization(this.authorization, {
      actorUserId,
      permission: STAFF_MANAGE_PERMISSION,
      companyId,
    });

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

  /**
   * Membership removal (Task 02.48-B2, H-1).
   *
   * Requires the fail-closed `dealer:staff_manage` authorization before any
   * read or write. The company primary owner (`companies.primary_user_id`) is
   * protected from removal through ordinary membership management. Removal and
   * company-scoped grant cleanup run in one READ COMMITTED transaction owned
   * here; the admin cleanup receives this transaction client and opens no
   * nested transaction.
   */
  async revokeMembership(
    companyId: string,
    userId: string,
    actorUserId: string,
  ): Promise<CompanyMember> {
    await requireAuthorization(this.authorization, {
      actorUserId,
      permission: STAFF_MANAGE_PERMISSION,
      companyId,
    });

    const company = await this.companies.getCompany(actorUserId, companyId);
    if (company.primaryUserId === userId) {
      throw new UnprocessableEntityException();
    }

    return persist(() =>
      this.repository.transaction(async (tx) => {
        const member = await this.repository.markMembershipRemoved(tx, companyId, userId);
        await this.admin.revokeCompanyScopedGrants(userId, companyId, actorUserId, tx);
        return member;
      }),
    );
  }
}