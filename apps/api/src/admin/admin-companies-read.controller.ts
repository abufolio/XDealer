import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';

import { CurrentAuth } from '../common/auth-context.js';
import type { AuthContext } from '../common/auth-context.js';
import { RequirePermission } from '../common/permissions.decorator.js';
import { AdminRateLimitGuard } from './admin-rate-limit.guard.js';
import { AdminCompaniesReadService } from './admin-companies-read.service.js';
import type {
  DealerCompanyDetailEnvelope,
  DealerCompanyListEnvelope,
} from './dto/dealer-company-read.dto.js';
import { ListDealerCompaniesQueryDto } from './dto/list-dealer-companies-query.dto.js';

/**
 * Dealer administration read controller (ADMIN-04, ODR-ADMIN-03).
 *
 * Separate from AdminController so these routes require platform
 * `dealer:read` and never inherit the mutation controller's class-level
 * `dealer:moderate` requirement.
 */
@Controller('admin/companies')
@RequirePermission('dealer:read', { scope: 'platform' })
@UseGuards(AdminRateLimitGuard)
export class AdminCompaniesReadController {
  constructor(
    @Inject(AdminCompaniesReadService)
    private readonly reads: AdminCompaniesReadService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  listDealerCompanies(
    @CurrentAuth() auth: AuthContext,
    @Query() query: ListDealerCompaniesQueryDto,
  ): Promise<DealerCompanyListEnvelope> {
    return this.reads.listDealerCompanies(auth.userId, query);
  }

  @Get(':companyId')
  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  getDealerCompany(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
  ): Promise<DealerCompanyDetailEnvelope> {
    return this.reads.getDealerCompany(auth.userId, companyId);
  }
}
