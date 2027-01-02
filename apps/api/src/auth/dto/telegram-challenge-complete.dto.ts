import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class TelegramChallengeCompleteDto {
  @Transform(trim)
  @IsString()
  @MaxLength(64)
  challengeId!: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(150)
  fullName?: string;
}