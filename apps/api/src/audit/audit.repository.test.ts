import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuditLog, Prisma } from '../generated/prisma/client.js';
import { AuditActorType } from '../generated/prisma/enums.js';
import { AuditRepository } from './audit.repository.js';

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';

const DATA: Prisma.AuditLogUncheckedCreateInput = {
  id: 'audit-1',
  actorUserId: ACTOR_ID,
  actorType: AuditActorType.user,
  companyId: 'company-1',
  action: 'dealer.verified',
  entityType: 'Company',
  entityId: 'company-1',
};

const AUDIT_ROW = {
  ...DATA,
  actorUserId: ACTOR_ID,
  companyId: 'company-1',
  entityId: 'company-1',
  before: null,
  after: null,
  ipHash: null,
  userAgent: null,
  requestId: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
} as unknown as AuditLog;

describe('AuditRepository', () => {
  let create: ReturnType<typeof vi.fn>;
  let tx: Prisma.TransactionClient;
  let repository: AuditRepository;

  beforeEach(() => {
    create = vi.fn();
    tx = {
      auditLog: { create },
      $transaction: vi.fn(() => {
        throw new Error('AuditRepository must not open a transaction.');
      }),
    } as unknown as Prisma.TransactionClient;
    repository = new AuditRepository();
  });

  it('writes through the supplied transaction client only', async () => {
    create.mockResolvedValue(AUDIT_ROW);

    const result = await repository.create(tx, DATA);

    expect(result).toBe(AUDIT_ROW);
    expect(create).toHaveBeenCalledWith({ data: DATA });
    expect(tx.$transaction).not.toHaveBeenCalled();
  });

  it('propagates a write failure unchanged', async () => {
    const failure = new Error('audit insert failed');
    create.mockRejectedValue(failure);

    await expect(repository.create(tx, DATA)).rejects.toBe(failure);
  });
});
