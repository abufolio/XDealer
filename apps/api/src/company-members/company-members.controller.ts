import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';

import { CurrentAuth } from '../common/auth-context.js';
import type { AuthContext } from '../common/auth-context.js';
import {
  AuthenticatedOnly,
  RequirePermission,
} from '../common/permissions.decorator.js';
import { CompanyMembersService } from './company-members.service.js';
import type { CompanyMemberEnvelope } from './company-members.types.js';
import type { CompanyMemberListEnvelope } from './company-members.types.js';
import type { AddCompanyMemberDto } from './dto/add-company-member.dto.js';
import type { ListCompanyMembersQueryDto } from './dto/list-company-members-query.dto.js';

@Controller('companies/:companyId/members')
export class CompanyMembersController {
  constructor(
    @Inject(CompanyMembersService) private readonly members: CompanyMembersService,
  ) {}

  @RequirePermission('dealer:staff_manage', {
    scope: 'company',
    companyParam: 'companyId',
  })
  @Post()
  async add(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Body() body: AddCompanyMemberDto,
  ): Promise<CompanyMemberEnvelope> {
    return {
      data: await this.members.addMember(companyId, auth.userId, body),
    };
  }

  @AuthenticatedOnly()
  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Query() query: ListCompanyMembersQueryDto,
  ): Promise<CompanyMemberListEnvelope> {
    return this.members.listMembers(companyId, auth.userId, query);
  }

  @RequirePermission('dealer:staff_manage', {
    scope: 'company',
    companyParam: 'companyId',
  })
  @Delete(':userId')
  async revoke(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<CompanyMemberEnvelope> {
    return {
      data: await this.members.revokeMembership(companyId, userId, auth.userId),
    };
  }
}