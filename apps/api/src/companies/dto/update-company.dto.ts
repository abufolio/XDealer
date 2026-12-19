import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Input contract for `PATCH /api/v1/companies/:id`.
 *
 * `type`, `status`, verification fields, `primaryUserId`, `deletedAt` and `id`
 * are not editable through the company profile endpoint.
 */
export class UpdateCompanyDto {
  @Transform(trim)
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Length(1, 200)
  name?: string;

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
