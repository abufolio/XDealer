import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export const DEFAULT_STORE_SEARCH_PAGE = 1;
export const DEFAULT_STORE_SEARCH_LIMIT = 20;
export const MAX_STORE_SEARCH_LIMIT = 100;
export const MAX_STORE_SEARCH_PAGE_DEPTH = 10_000;

export class SearchProductsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_STORE_SEARCH_LIMIT)
  limit?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  brand?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  barcode?: string;

  @IsOptional()
  @IsString()
  @IsIn(['relevance', 'name'])
  sort?: 'relevance' | 'name';
}
