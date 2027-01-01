import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';

import { CompanyStatus } from '../../generated/prisma/enums.js';

export const DEFAULT_ADMIN_COMPANY_PAGE = 1;
export const DEFAULT_ADMIN_COMPANY_LIMIT = 20;
export const MAX_ADMIN_COMPANY_LIMIT = 100;
export const MAX_ADMIN_COMPANY_PAGE = 1_000_000;
export const ADMIN_COMPANY_NAME_MAX_LENGTH = 100;

export const ADMIN_COMPANY_SORT_FIELDS = ['createdAt', 'updatedAt', 'name'] as const;
export type AdminCompanySortField = (typeof ADMIN_COMPANY_SORT_FIELDS)[number];

export const ADMIN_COMPANY_SORT_ORDERS = ['asc', 'desc'] as const;
export type AdminCompanySortOrder = (typeof ADMIN_COMPANY_SORT_ORDERS)[number];

const normalizeSearch = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

/** Query contract for `GET /api/v1/admin/companies`. */
export class ListDealerCompaniesQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_ADMIN_COMPANY_PAGE)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_ADMIN_COMPANY_LIMIT)
  limit?: number;

  @IsOptional()
  @Transform(normalizeSearch)
  @IsString()
  @Length(1, ADMIN_COMPANY_NAME_MAX_LENGTH)
  q?: string;

  @IsOptional()
  @IsEnum(CompanyStatus)
  status?: CompanyStatus;

  @IsOptional()
  @IsUUID()
  regionId?: string;

  @IsOptional()
  @IsIn(ADMIN_COMPANY_SORT_FIELDS)
  sortBy?: AdminCompanySortField;

  @IsOptional()
  @IsIn(ADMIN_COMPANY_SORT_ORDERS)
  sortOrder?: AdminCompanySortOrder;
}
