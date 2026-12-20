import { Module } from '@nestjs/common';

import { AdminModule } from '../admin/admin.module.js';
import { CompaniesModule } from '../companies/companies.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { CompanyMembersController } from './company-members.controller.js';
import { CompanyMembersRepository } from './company-members.repository.js';
import { CompanyMembersService } from './company-members.service.js';

@Module({
  imports: [PrismaModule, CompaniesModule, AdminModule],
  controllers: [CompanyMembersController],
  providers: [CompanyMembersRepository, CompanyMembersService],
  exports: [CompanyMembersService],
})
export class CompanyMembersModule {}