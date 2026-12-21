import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';

import { ProductBaseUnit, ProductDimension } from '../../generated/prisma/enums.js';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const toStringValue = ({ value }: { value: unknown }): unknown =>
  value === undefined || value === null ? value : String(value);

export class CreateProductDto {
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  nameUz!: string;

  @Transform(trim)
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(200)
  nameRu?: string | null;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  brand?: string | null;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  category?: string | null;

  @IsEnum(ProductDimension)
  dimension!: ProductDimension;

  @IsEnum(ProductBaseUnit)
  baseUnit!: ProductBaseUnit;

  @Transform(toStringValue)
  @IsString()
  @IsNotEmpty()
  baseQuantity!: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(64)
  barcode?: string | null;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(50)
  packagingType?: string | null;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  description?: string | null;
}
