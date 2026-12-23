import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length } from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CompanyModerationReasonDto {
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(1, 255)
  reason?: string;
}
