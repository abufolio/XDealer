import { randomUUID } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { CompanyType } from '../generated/prisma/enums.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Company } from '../generated/prisma/client.js';
import { CompaniesRepository } from './companies.repository.js';
import {
  COMPANY_OWNER_MEMBERSHIP_PROVISIONER,
  type CompanyOwnerMembershipProvisioner,
} from '../company-members/company-owner-membership-provisioner.js';
import {
  DEFAULT_COMPANY_LIMIT,
  DEFAULT_COMPANY_PAGE,
  MAX_COMPANY_LIMIT,
} from './dto/list-companies-query.dto.js';
import type { ListCompaniesQueryDto } from './dto/list-companies-query.dto.js';
import type { CreateCompanyDto } from './dto/create-company.dto.js';
import type { UpdateCompanyDto } from './dto/update-company.dto.js';
import type { CompanyListEnvelope } from './companies.types.js';
import {
  COMPANY_LOGO_POLICY,
  EMPTY_COMPANY_LOGO_POLICY,
  sanitizeCompanyLogoUrl,
  validateCompanyLogoUrl,
  type CompanyLogoPolicy,
} from '../common/company-logo-url.js';

/**
 * New companies start in `pending` verification status (DATA_FLOW.md §1,
 * USER_FLOWS.md §2, TC-02). The database still has no DEFAULT for
 * `companies.status`; Database Freeze remains NO-GO.
 */
const INITIAL_COMPANY_STATUS = 'pending' as const;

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
export class CompaniesService {
  constructor(
    @Inject(CompaniesRepository) private readonly repository: CompaniesRepository,
    @Optional()
    @Inject(COMPANY_OWNER_MEMBERSHIP_PROVISIONER)
    private ownerMembershipProvisioner?: CompanyOwnerMembershipProvisioner,
    @Optional()
    @Inject(COMPANY_LOGO_POLICY)
    private readonly logoPolicy?: CompanyLogoPolicy,
  ) {}

  private policy(): CompanyLogoPolicy {
    return this.logoPolicy ?? EMPTY_COMPANY_LOGO_POLICY;
  }

  private requireValidLogoUrl(value: unknown): string | null {
    const result = validateCompanyLogoUrl(value, this.policy());
    if (!result.ok) {
      // Never log or echo the rejected raw value.
      throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    }
    return result.value;
  }

  private toSafeCompany(company: Company): Company {
    const safeLogo = sanitizeCompanyLogoUrl(company.logoUrl, this.policy());
    if ((company.logoUrl ?? null) === safeLogo) {
      return company;
    }
    return { ...company, logoUrl: safeLogo };
  }

  setOwnerMembershipProvisioner(
    provisioner: CompanyOwnerMembershipProvisioner,
  ): void {
    this.ownerMembershipProvisioner = provisioner;
  }

  async createCompany(userId: string, input: CreateCompanyDto): Promise<Company> {
    this.requireDealerStir(input.type, input.stir);
    const logoUrl =
      input.logoUrl === undefined ? null : this.requireValidLogoUrl(input.logoUrl);

    const data: Prisma.CompanyUncheckedCreateInput = {
      id: randomUUID(),
      type: input.type,
      name: input.name,
      stir: input.stir ?? null,
      legalAddress: input.legalAddress ?? null,
      regionId: input.regionId ?? null,
      districtId: input.districtId ?? null,
      logoUrl,
      description: input.description ?? null,
      status: INITIAL_COMPANY_STATUS,
      primaryUserId: userId,
    };

    return persist(() =>
      this.repository.transaction(async (tx) => {
        const company = await this.repository.create(data, tx);
        if (this.ownerMembershipProvisioner !== undefined) {
          await this.ownerMembershipProvisioner.provisionOwnerMembership(
            tx,
            company.id,
            userId,
            company.type,
          );
        }
        return this.toSafeCompany(company);
      }),
    );
  }

  async getCompany(userId: string, id: string): Promise<Company> {
    const company = await persist(() => this.repository.findByIdForUser(userId, id));
    if (company === null) {
      throw new NotFoundException();
    }
    return this.toSafeCompany(company);
  }

  async listCompanies(
    userId: string,
    query: ListCompaniesQueryDto,
  ): Promise<CompanyListEnvelope> {
    const page = query.page ?? DEFAULT_COMPANY_PAGE;
    const limit = query.limit ?? DEFAULT_COMPANY_LIMIT;
    const safeLimit = Math.min(limit, MAX_COMPANY_LIMIT);
    const { items, total } = await persist(() =>
      this.repository.findPageForUser(userId, {
        skip: (page - 1) * safeLimit,
        take: safeLimit,
      }),
    );
    return {
      data: items.map((item) => this.toSafeCompany(item)),
      meta: {
        page,
        limit: safeLimit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / safeLimit),
      },
    };
  }

  async updateCompany(
    userId: string,
    id: string,
    input: UpdateCompanyDto,
  ): Promise<Company> {
    const existing = await persist(() => this.repository.findByIdForUser(userId, id));
    if (existing === null) {
      throw new NotFoundException();
    }

    if (input.stir !== undefined) {
      this.requireDealerStir(existing.type, input.stir);
    }

    const data: Prisma.CompanyUncheckedUpdateInput = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.stir !== undefined) data.stir = input.stir;
    if (input.legalAddress !== undefined) data.legalAddress = input.legalAddress;
    if (input.regionId !== undefined) data.regionId = input.regionId;
    if (input.districtId !== undefined) data.districtId = input.districtId;
    if (input.description !== undefined) data.description = input.description;
    if (input.logoUrl !== undefined) {
      data.logoUrl = this.requireValidLogoUrl(input.logoUrl);
    }

    if (Object.keys(data).length === 0) {
      return this.toSafeCompany(existing);
    }

    const updated = await persist(() => this.repository.updateForUser(userId, id, data));
    return this.toSafeCompany(updated);
  }

  private requireDealerStir(type: CompanyType, stir: string | undefined): void {
    if (type === CompanyType.dealer && (stir === undefined || stir.trim() === '')) {
      throw new UnprocessableEntityException();
    }
  }
}