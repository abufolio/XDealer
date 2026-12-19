import { IsUUID } from 'class-validator';

export class AddCompanyMemberDto {
  @IsUUID()
  userId!: string;

  @IsUUID()
  roleId!: string;
}