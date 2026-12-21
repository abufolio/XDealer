import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import { CurrentAuth } from '../common/auth-context.js';
import type { AuthContext } from '../common/auth-context.js';
import { AuthenticatedOnly } from '../common/permissions.decorator.js';
import { CompaniesService } from './companies.service.js';
import type {
  CompanyEnvelope,
  CompanyListEnvelope,
} from './companies.types.js';
import type { CreateCompanyDto } from './dto/create-company.dto.js';
import type { ListCompaniesQueryDto } from './dto/list-companies-query.dto.js';
import type { UpdateCompanyDto } from './dto/update-company.dto.js';

// No declarative permission contract exists for company CRUD/read routes yet.
// They keep the existing authenticated-only + repository ownership checks.
@AuthenticatedOnly()
@Controller('companies')
export class CompaniesController {
  constructor(@Inject(CompaniesService) private readonly companies: CompaniesService) {}

  @Post()
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateCompanyDto,
  ): Promise<CompanyEnvelope> {
    return { data: await this.companies.createCompany(auth.userId, body) };
  }

  @Get()
  list(
    @CurrentAuth() auth: AuthContext,
    @Query() query: ListCompaniesQueryDto,
  ): Promise<CompanyListEnvelope> {
    return this.companies.listCompanies(auth.userId, query);
  }

  @Get(':id')
  async getById(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CompanyEnvelope> {
    return { data: await this.companies.getCompany(auth.userId, id) };
  }

  @Patch(':id')
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCompanyDto,
  ): Promise<CompanyEnvelope> {
    return { data: await this.companies.updateCompany(auth.userId, id, body) };
  }
}
