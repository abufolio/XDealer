import { Module } from '@nestjs/common';

import { CompaniesModule } from './companies/companies.module.js';
import { CompanyMembersModule } from './company-members/company-members.module.js';
import { AppConfigModule } from './config/config.module.js';
import { HealthModule } from './health/health.module.js';
import { PrismaModule } from './prisma/prisma.module.js';

@Module({
  imports: [AppConfigModule, PrismaModule, HealthModule, CompaniesModule, CompanyMembersModule],
})
export class AppModule {}
