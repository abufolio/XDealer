import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AdminRepository } from './admin.repository.js';
import { AdminService } from './admin.service.js';

/**
 * AdminModule owns platform grant writes (`user_roles`, `user_permissions`).
 *
 * No HTTP controller is registered yet. Authorization, HTTP contracts and
 * Q-Identity-08 conflict enforcement remain open decisions.
 */
@Module({
  imports: [PrismaModule, AuditModule],
  providers: [AdminRepository, AdminService],
  exports: [AdminService],
})
export class AdminModule {}
