import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';

import { CurrentAuth } from '../common/auth-context.js';
import type { AuthContext } from '../common/auth-context.js';
import { RequirePermission } from '../common/permissions.decorator.js';
import { AdminRateLimitGuard } from './admin-rate-limit.guard.js';
import { AdminService } from './admin.service.js';
import { CompanyModerationReasonDto } from './dto/company-moderation-reason.dto.js';
import {
  toCompanyModerationResponse,
  type CompanyModerationResponseDto,
} from './dto/company-moderation-result.dto.js';
import { RejectCompanyDto } from './dto/reject-company.dto.js';
import { SuspendCompanyDto } from './dto/suspend-company.dto.js';

@Controller('admin/companies')
@RequirePermission('dealer:moderate', { scope: 'platform' })
@UseGuards(AdminRateLimitGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Post(':companyId/approve')
  async approve(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Body() body?: CompanyModerationReasonDto,
  ): Promise<CompanyModerationResponseDto> {
    const company = await this.admin.approveCompany(
      auth.userId,
      companyId,
      body?.reason,
    );
    return toCompanyModerationResponse(company);
  }

  @Post(':companyId/reject')
  async reject(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Body() body: RejectCompanyDto,
  ): Promise<CompanyModerationResponseDto> {
    const company = await this.admin.rejectCompany(
      auth.userId,
      companyId,
      body.reason,
    );
    return toCompanyModerationResponse(company);
  }

  @Post(':companyId/suspend')
  async suspend(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Body() body: SuspendCompanyDto,
  ): Promise<CompanyModerationResponseDto> {
    const company = await this.admin.suspendCompany(
      auth.userId,
      companyId,
      body.reason,
    );
    return toCompanyModerationResponse(company);
  }

  @Post(':companyId/restore')
  async restore(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Body() body?: CompanyModerationReasonDto,
  ): Promise<CompanyModerationResponseDto> {
    const company = await this.admin.restoreCompany(
      auth.userId,
      companyId,
      body?.reason,
    );
    return toCompanyModerationResponse(company);
  }

  @Post(':companyId/reconsider')
  async reconsider(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Body() body?: CompanyModerationReasonDto,
  ): Promise<CompanyModerationResponseDto> {
    const company = await this.admin.reconsiderCompany(
      auth.userId,
      companyId,
      body?.reason,
    );
    return toCompanyModerationResponse(company);
  }
}
