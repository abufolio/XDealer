import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  ValidateIf,
} from 'class-validator';

import { CompanyType } from '../../generated/prisma/enums.js';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Input contract for `POST /api/v1/companies`.
 *
 * Only profile fields owned by CompaniesModule are accepted. `status`,
 * `primaryUserId`, verification fields and `id` are server-managed and are
 * rejected by the global whitelist pipe.
 */
export class CreateCompanyDto {
  @IsEnum(CompanyType)
  type!: CompanyType;

  @Transform(trim)
  @IsString()
  @Length(1, 200)
  name!: string;

  @Transform(trim)
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  stir?: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  legalAddress?: string | null;

  @IsOptional()
  @IsUUID()
  regionId?: string | null;

  @IsOptional()
  @IsUUID()
  districtId?: string | null;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  logoUrl?: string | null;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  description?: string | null;
}
