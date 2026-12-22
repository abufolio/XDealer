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

import { CompanyType, MemberStatus, RoleScope } from '../generated/prisma/enums.js';
import { Prisma } from '../generated/prisma/client.js';
import type { OnModuleInit } from '@nestjs/common';
import type { CompanyMember } from '../generated/prisma/client.js';

import { AdminMembershipGrantCleanup } from '../admin/admin.membership-grant-cleanup.js';
import {
  AUTHORIZATION_PROVIDER,
  requireAuthorization,
  type AuthorizationProvider,
} from '../common/authorization.js';
import { canonicalUuid } from '../common/uuid.js';
import { CompaniesService } from '../companies/companies.service.js';
import { CompanyMembersRepository } from './company-members.repository.js';
import {
  COMPANY_OWNER_MEMBERSHIP_PROVISIONER,
  type CompanyOwnerMembershipProvisioner,
} from './company-owner-membership-provisioner.js';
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

/**
 * Documented owner role code per company type
 * (DATABASE_DESIGN.md seed roles, USER_ROLES_AND_PERMISSIONS.md §1).
 *
 * `distributor` has no documented company owner role code. It fails closed
 * instead of inventing one.
 */
const OWNER_ROLE_CODE_BY_COMPANY_TYPE: Readonly<Record<CompanyType, string | null>> = {
  dealer: 'dealer_owner',
  store: 'store',
  distributor: null,
};

function requireUuid(value: unknown): string {
  const canonical = canonicalUuid(value);
  if (canonical === null) {
    throw new UnprocessableEntityException();
  }
  return canonical;
}

@Injectable()
export class CompanyMembersService implements CompanyOwnerMembershipProvisioner, OnModuleInit {
  constructor(
    @Inject(CompanyMembersRepository)
    private readonly repository: CompanyMembersRepository,
    @Inject(CompaniesService) private readonly companies: CompaniesService,
    @Inject(AdminMembershipGrantCleanup)
    private readonly cleanup: AdminMembershipGrantCleanup,
    @Optional()
    @Inject(AUTHORIZATION_PROVIDER)
    private readonly authorization?: AuthorizationProvider,
  ) {}

  onModuleInit(): void {
    this.companies.setOwnerMembershipProvisioner(this);
  }

  async provisionOwnerMembership(
    tx: any,
    companyId: string,
    userId: string,
    companyType: CompanyType,
  ): Promise<void> {
    const canonicalCompanyId = requireUuid(companyId);
    const canonicalUserId = requireUuid(userId);
    const ownerRoleCode = OWNER_ROLE_CODE_BY_COMPANY_TYPE[companyType];
    if (ownerRoleCode === null || ownerRoleCode === undefined) {
      throw new UnprocessableEntityException();
    }

    const role = await this.repository.findRoleByCode(ownerRoleCode, tx);
    if (role === null || role.scope !== RoleScope.company) {
      throw new UnprocessableEntityException();
    }

    const existing = await this.repository.findMembership(
      canonicalCompanyId,
      canonicalUserId,
      tx,
    );
    if (existing !== null) {
      if (existing.status !== MemberStatus.active) {
        throw new ConflictException();
      }
      return;
    }

    try {
      await this.repository.create(
        {
          id: randomUUID(),
          companyId: canonicalCompanyId,
          userId: canonicalUserId,
          roleId: role.id,
          status: MemberStatus.active,
          invitedBy: null,
        },
        tx,
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const raced = await this.repository.findMembership(
          canonicalCompanyId,
          canonicalUserId,
          tx,
        );
        if (raced !== null && raced.status === MemberStatus.active) {
          return;
        }
      }
      throw error;
    }
  }

  /**
   * Membership mutation (Task 02.48-B2, H-1).
   *
   * Company read access alone never authorizes a mutation. The actor must pass
   * the fail-closed `dealer:staff_manage` authorization check. Production
   * registers PersistedAuthorizationProvider through AuthModule; denial,
   * provider errors or missing wiring fail closed with 403.
   */
  async addMember(
    companyId: string,
    actorUserId: string,
    input: AddCompanyMemberDto,
  ): Promise<CompanyMember> {
    const canonicalCompanyId = requireUuid(companyId);
    const canonicalActorId = requireUuid(actorUserId);
    if (input === null || typeof input !== 'object') {
      throw new UnprocessableEntityException();
    }
    const canonicalUserId = requireUuid(input.userId);
    const canonicalRoleId = requireUuid(input.roleId);

    await requireAuthorization(this.authorization, {
      actorUserId: canonicalActorId,
      permission: STAFF_MANAGE_PERMISSION,
      companyId: canonicalCompanyId,
    });

    // Tenant boundary: the actor must be able to read the company.
    await this.companies.getCompany(canonicalActorId, canonicalCompanyId);

    const role = await persist(() => this.repository.findRoleById(canonicalRoleId));
    if (role === null || role.scope !== RoleScope.company) {
      throw new UnprocessableEntityException();
    }

    const data: Prisma.CompanyMemberUncheckedCreateInput = {
      id: randomUUID(),
      companyId: canonicalCompanyId,
      userId: canonicalUserId,
      roleId: canonicalRoleId,
      status: MemberStatus.active,
      invitedBy: canonicalActorId,
    };

    return persist(() => this.repository.create(data));
  }

  async listMembers(
    companyId: string,
    actorUserId: string,
    query: ListCompanyMembersQueryDto,
  ): Promise<CompanyMemberListEnvelope> {
    const canonicalCompanyId = requireUuid(companyId);
    const canonicalActorId = requireUuid(actorUserId);
    await this.companies.getCompany(canonicalActorId, canonicalCompanyId);

    const page = query.page ?? DEFAULT_MEMBER_PAGE;
    const limit = query.limit ?? DEFAULT_MEMBER_LIMIT;
    const safeLimit = Math.min(limit, MAX_MEMBER_LIMIT);

    const { items, total } = await persist(() =>
      this.repository.findPageForCompany(canonicalCompanyId, {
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
    const canonicalCompanyId = requireUuid(companyId);
    const canonicalUserId = requireUuid(userId);
    const canonicalActorId = requireUuid(actorUserId);
    await requireAuthorization(this.authorization, {
      actorUserId: canonicalActorId,
      permission: STAFF_MANAGE_PERMISSION,
      companyId: canonicalCompanyId,
    });

    const company = await this.companies.getCompany(canonicalActorId, canonicalCompanyId);
    if (canonicalUuid(company.primaryUserId) === canonicalUserId) {
      throw new UnprocessableEntityException();
    }

    return persist(() =>
      this.repository.transaction(async (tx) => {
        const member = await this.repository.markMembershipRemoved(
          tx,
          canonicalCompanyId,
          canonicalUserId,
        );
        await this.cleanup.revokeCompanyScopedGrants(
          canonicalUserId,
          canonicalCompanyId,
          canonicalActorId,
          tx,
        );
        return member;
      }),
    );
  }
}