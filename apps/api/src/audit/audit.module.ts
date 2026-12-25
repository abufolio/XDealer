import { Module } from '@nestjs/common';

import { AuditRepository } from './audit.repository.js';
import { AuditService } from './audit.service.js';

@Module({
  providers: [AuditRepository, AuditService],
  exports: [AuditService],
})
export class AuditModule {}

/**
 * Public composition helper for callers that build an AuditService outside
 * the Nest container (for example PostgreSQL integration tests). It keeps the
 * private AuditRepository inside the audit module.
 */
export function createAuditService(): AuditService {
  return new AuditService(new AuditRepository());
}
