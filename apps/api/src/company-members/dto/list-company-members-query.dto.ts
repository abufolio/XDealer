import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export const DEFAULT_MEMBER_PAGE = 1;
export const DEFAULT_MEMBER_LIMIT = 20;
export const MAX_MEMBER_LIMIT = 100;

/** Query contract for `GET /api/v1/companies/:companyId/members`. */
export class ListCompanyMembersQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_MEMBER_LIMIT)
  limit?: number;
}