import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AdminMembershipGrantCleanup } from './admin.membership-grant-cleanup.js';
import { AdminCompaniesReadController } from './admin-companies-read.controller.js';
import { AdminCompaniesReadService } from './admin-companies-read.service.js';
import { AdminController } from './admin.controller.js';
import { AdminRepository } from './admin.repository.js';
import { AdminService } from './admin.service.js';
import { AuthorizationCatalogProvisioningService } from './authorization-catalog.provisioning.js';
import { PlatformOperatorBootstrapService } from './platform-operator.bootstrap.js';

/**
 * AdminModule owns platform grant writes (`user_roles`, `user_permissions`).
 *
 * No HTTP controller is registered yet. Task 02.48-B2: privileged grant
 * lifecycle methods fail closed unless an explicit AuthorizationProvider is
 * injected; AppModule registers PersistedAuthorizationProvider globally through
 * AuthModule. Task 02.48-B3-R1: `AdminService` stays
 * internal to this module. The only exported capability is the narrow,
 * trusted internal `AdminMembershipGrantCleanup` contract consumed by
 * `CompanyMembersModule`. HTTP contracts, the Q-Identity-07 provider rule and
 * Q-Identity-08 conflict enforcement remain open decisions.
 */
@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [AdminController, AdminCompaniesReadController],
  providers: [
    AdminRepository,
    AdminService,
    AdminCompaniesReadService,
    AdminMembershipGrantCleanup,
    AuthorizationCatalogProvisioningService,
    PlatformOperatorBootstrapService,
  ],
  exports: [AdminMembershipGrantCleanup, AuthorizationCatalogProvisioningService, PlatformOperatorBootstrapService],
})
export class AdminModule {}
