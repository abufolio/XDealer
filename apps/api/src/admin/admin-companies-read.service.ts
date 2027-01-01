import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';

import {
  AUTHORIZATION_PROVIDER,
  requireAuthorization,
  type AuthorizationProvider,
} from '../common/authorization.js';
import { canonicalUuid } from '../common/uuid.js';
import {
  COMPANY_LOGO_POLICY,
  EMPTY_COMPANY_LOGO_POLICY,
  sanitizeCompanyLogoUrl,
  type CompanyLogoPolicy,
} from '../common/company-logo-url.js';
import { Prisma } from '../generated/prisma/client.js';
import { CompanyStatus, CompanyType } from '../generated/prisma/enums.js';
import { AdminRepository } from './admin.repository.js';
import {
  ADMIN_COMPANY_NAME_MAX_LENGTH,
  ADMIN_COMPANY_SORT_FIELDS,
  ADMIN_COMPANY_SORT_ORDERS,
  DEFAULT_ADMIN_COMPANY_LIMIT,
  DEFAULT_ADMIN_COMPANY_PAGE,
  MAX_ADMIN_COMPANY_LIMIT,
  MAX_ADMIN_COMPANY_PAGE_DEPTH,
  type AdminCompanySortField,
  type AdminCompanySortOrder,
  type ListDealerCompaniesQueryDto,
} from './dto/list-dealer-companies-query.dto.js';
import {
  toDealerCompanyDetailDto,
  toDealerCompanySummaryDto,
  type DealerCompanyDetailEnvelope,
  type DealerCompanyListEnvelope,
} from './dto/dealer-company-read.dto.js';

const DEALER_READ_PERMISSION = 'dealer:read';
const KNOWN_QUERY_KEYS = new Set([
  'page',
  'limit',
  'q',
  'status',
  'regionId',
  'sortBy',
  'sortOrder',
]);

function invalidQuery(): never {
  throw new BadRequestException({ code: 'VALIDATION_FAILED' });
}

function mapReadError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientInitializationError) {
    throw new ServiceUnavailableException();
  }
  throw error;
}

function validateSortField(value: unknown): AdminCompanySortField {
  if (
    typeof value === 'string' &&
    (ADMIN_COMPANY_SORT_FIELDS as readonly string[]).includes(value)
  ) {
    return value as AdminCompanySortField;
  }
  return invalidQuery();
}

function validateSortOrder(value: unknown): AdminCompanySortOrder {
  if (
    typeof value === 'string' &&
    (ADMIN_COMPANY_SORT_ORDERS as readonly string[]).includes(value)
  ) {
    return value as AdminCompanySortOrder;
  }
  return invalidQuery();
}

function validateOptionalStatus(value: unknown): CompanyStatus | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (
    typeof value === 'string' &&
    (Object.values(CompanyStatus) as readonly string[]).includes(value)
  ) {
    return value as CompanyStatus;
  }
  return invalidQuery();
}

function validateOptionalRegionId(value: unknown): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const canonical = canonicalUuid(value);
  if (canonical === null) {
    return invalidQuery();
  }
  return canonical;
}

function validateOptionalSearch(value: unknown): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    return invalidQuery();
  }
  const normalized = value.trim().replace(/\s+/g, ' ');
  if (
    normalized.length === 0 ||
    [...normalized].length > ADMIN_COMPANY_NAME_MAX_LENGTH
  ) {
    return invalidQuery();
  }
  return normalized;
}

function validatePageNumber(value: unknown, fallback: number, max: number): number {
  const resolved = value === undefined ? fallback : value;
  if (
    typeof resolved !== 'number' ||
    !Number.isSafeInteger(resolved) ||
    resolved < 1 ||
    resolved > max
  ) {
    return invalidQuery();
  }
  return resolved;
}

/**
 * Read-only dealer administration service (ADMIN-04).
 *
 * Every method checks platform `dealer:read` through the single authorization
 * gate before any query. The HTTP route also enforces the same permission in
 * PermissionsGuard; the double resolution is the existing pattern used by
 * AdminService moderation methods and keeps direct callers safe.
 *
 * Eligibility (dealer type, non-deleted) is part of the repository query, not
 * an in-memory filter. Responses use explicit allowlisted mappers.
 */
@Injectable()
export class AdminCompaniesReadService {
  constructor(
    @Inject(AdminRepository) private readonly repository: AdminRepository,
    @Optional()
    @Inject(AUTHORIZATION_PROVIDER)
    private readonly authorization?: AuthorizationProvider,
    @Optional()
    @Inject(COMPANY_LOGO_POLICY)
    private readonly logoPolicy?: CompanyLogoPolicy,
  ) {}

  private safeLogo(value: string | null): string | null {
    return sanitizeCompanyLogoUrl(
      value,
      this.logoPolicy ?? EMPTY_COMPANY_LOGO_POLICY,
    );
  }

  async listDealerCompanies(
    actorId: string,
    query: ListDealerCompaniesQueryDto = {},
  ): Promise<DealerCompanyListEnvelope> {
    await requireAuthorization(this.authorization, {
      actorUserId: actorId,
      permission: DEALER_READ_PERMISSION,
      companyId: null,
    });

    if (
      typeof query !== 'object' ||
      query === null ||
      Array.isArray(query)
    ) {
      return invalidQuery();
    }
    for (const key of Object.keys(query)) {
      if (!KNOWN_QUERY_KEYS.has(key)) {
        return invalidQuery();
      }
    }

    const page = validatePageNumber(
      query.page,
      DEFAULT_ADMIN_COMPANY_PAGE,
      Number.MAX_SAFE_INTEGER,
    );
    const limit = validatePageNumber(
      query.limit,
      DEFAULT_ADMIN_COMPANY_LIMIT,
      MAX_ADMIN_COMPANY_LIMIT,
    );
    if (
      !Number.isSafeInteger(page * limit) ||
      page * limit > MAX_ADMIN_COMPANY_PAGE_DEPTH
    ) {
      throw new BadRequestException({ code: 'PAGINATION_TOO_DEEP' });
    }
    const skip = (page - 1) * limit;
    if (!Number.isSafeInteger(skip)) {
      return invalidQuery();
    }

    const status = validateOptionalStatus(query.status);
    const regionId = validateOptionalRegionId(query.regionId);
    const q = validateOptionalSearch(query.q);
    const sortBy = validateSortField(query.sortBy ?? 'createdAt');
    const sortOrder = validateSortOrder(query.sortOrder ?? 'desc');

    let result;
    try {
      result = await this.repository.findDealerCompanies({
        skip,
        take: limit,
        ...(status === undefined ? {} : { status }),
        ...(regionId === undefined ? {} : { regionId }),
        ...(q === undefined ? {} : { q }),
        sortBy,
        sortOrder,
      });
    } catch (error) {
      mapReadError(error);
    }

    const total = result.total;
    return {
      data: result.items.map((item) =>
        toDealerCompanySummaryDto({ ...item, logoUrl: this.safeLogo(item.logoUrl) }),
      ),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async getDealerCompany(
    actorId: string,
    companyId: string,
  ): Promise<DealerCompanyDetailEnvelope> {
    await requireAuthorization(this.authorization, {
      actorUserId: actorId,
      permission: DEALER_READ_PERMISSION,
      companyId: null,
    });

    const canonical = canonicalUuid(companyId);
    if (canonical === null) {
      throw new NotFoundException();
    }

    let row;
    try {
      row = await this.repository.findDealerCompanyById(canonical);
    } catch (error) {
      mapReadError(error);
    }
    if (row === null || row.type !== CompanyType.dealer) {
      throw new NotFoundException();
    }
    return {
      data: toDealerCompanyDetailDto({ ...row, logoUrl: this.safeLogo(row.logoUrl) }),
    };
  }
}
