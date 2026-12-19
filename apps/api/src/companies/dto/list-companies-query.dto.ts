import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export const DEFAULT_COMPANY_PAGE = 1;
export const DEFAULT_COMPANY_LIMIT = 20;
export const MAX_COMPANY_LIMIT = 100;

/** Query contract for `GET /api/v1/companies`. */
export class ListCompaniesQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_COMPANY_LIMIT)
  limit?: number;
}
