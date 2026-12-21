import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';

import { AvailabilityStatus, OfferStatus } from '../../generated/prisma/enums.js';

export const DEFAULT_OFFER_PAGE = 1;
export const DEFAULT_OFFER_LIMIT = 20;
export const MAX_OFFER_LIMIT = 100;
export const MAX_OFFER_PAGE_DEPTH = 10_000;

export class ListOffersQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_OFFER_LIMIT)
  limit?: number;

  @IsOptional()
  @IsEnum(OfferStatus)
  status?: OfferStatus;

  @IsOptional()
  @IsEnum(AvailabilityStatus)
  availabilityStatus?: AvailabilityStatus;

  @IsOptional()
  @IsUUID()
  productId?: string;
}
