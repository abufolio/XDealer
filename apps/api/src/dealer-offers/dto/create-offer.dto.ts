import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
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

export class CreateOfferDto {
  @IsUUID()
  productId!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @Matches(/^\d+(\.\d{1,2})?$/)
  @MaxLength(20)
  price!: string;

  @IsEnum(SellingUnit)
  sellingUnit!: SellingUnit;

  @Transform(toNumberOrNull)
  @IsOptional()
  @ValidateIf((object, value) => object.sellingUnit === 'box' || value !== null && value !== undefined)
  @IsInt()
  @Min(1)
  packQuantity?: number | null;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  minOrderQty!: number;

  @IsEnum(AvailabilityStatus)
  availabilityStatus!: AvailabilityStatus;

  @Transform(trim)
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  priceValidUntil?: string | null;
}
