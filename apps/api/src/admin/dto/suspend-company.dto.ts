import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class SuspendCompanyDto {
  @Transform(trim)
  @IsString()
  @Length(1, 255)
  reason!: string;
}
