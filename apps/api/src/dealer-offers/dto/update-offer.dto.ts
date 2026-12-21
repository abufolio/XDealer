import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

import { AvailabilityStatus, SellingUnit } from '../../generated/prisma/enums.js';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const toNumberOrNull = ({ value }: { value: unknown }): unknown => {
  if (value === undefined || value === null) {
    return value;
  }
  return Number(value);
};

export class UpdateOfferDto {
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  @MaxLength(20)
  price?: string;

  @IsOptional()
  @IsEnum(SellingUnit)
  sellingUnit?: SellingUnit;

  @Transform(toNumberOrNull)
  @IsOptional()
  packQuantity?: number | null;

  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  minOrderQty?: number;

  @IsOptional()
  @IsEnum(AvailabilityStatus)
  availabilityStatus?: AvailabilityStatus;

  @Transform(trim)
  @IsOptional()
  @ValidateIf((_object, value) => value !== null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  priceValidUntil?: string | null;
}
