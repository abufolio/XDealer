import { Module } from '@nestjs/common';

import { AdminModule } from './admin/admin.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CompaniesModule } from './companies/companies.module.js';
import { CompanyMembersModule } from './company-members/company-members.module.js';
import { DealerOffersModule } from './dealer-offers/dealer-offers.module.js';
import { AppConfigModule } from './config/config.module.js';
import { HealthModule } from './health/health.module.js';
import { ProductsModule } from './products/products.module.js';
import { PrismaModule } from './prisma/prisma.module.js';

@Module({
  imports: [
    AppConfigModule,
    PrismaModule,
    AuthModule.register(),
    HealthModule,
    AuditModule,
    AdminModule,
    CompaniesModule,
    CompanyMembersModule,
    DealerOffersModule,
    ProductsModule,
  ],
})
export class AppModule {}
