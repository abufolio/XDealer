import { Injectable } from '@nestjs/common';

import type { AuditLog, Prisma } from '../generated/prisma/client.js';

/**
 * Persistence for `audit_logs`.
 *
 * AuditModule is the only writer of this table. The repository always uses the
 * caller's transaction client; it has no PrismaService of its own, so it cannot
 * open, commit or roll back a transaction.
 */
@Injectable()
export class AuditRepository {
  create(tx: Prisma.TransactionClient, data: Prisma.AuditLogUncheckedCreateInput): Promise<AuditLog> {
    return tx.auditLog.create({ data });
  }
}
