import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export const DEFAULT_STORE_OFFER_PAGE = 1;
export const DEFAULT_STORE_OFFER_LIMIT = 20;
export const MAX_STORE_OFFER_LIMIT = 100;
export const MAX_STORE_OFFER_PAGE_DEPTH = 10_000;

export class ProductOffersQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_STORE_OFFER_LIMIT)
  limit?: number;

  @IsOptional()
  @IsString()
  @IsIn(['price_asc', 'price_desc'])
  sort?: 'price_asc' | 'price_desc';
}
