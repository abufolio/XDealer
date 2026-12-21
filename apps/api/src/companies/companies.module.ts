import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module.js';
import { AuthorizationResolutionService } from './authorization-resolution.service.js';
import { CompaniesController } from './companies.controller.js';
import { CompaniesRepository } from './companies.repository.js';
import { CompaniesService } from './companies.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [CompaniesController],
  providers: [CompaniesRepository, CompaniesService, AuthorizationResolutionService],
  exports: [CompaniesService, AuthorizationResolutionService],
})
export class CompaniesModule {}
