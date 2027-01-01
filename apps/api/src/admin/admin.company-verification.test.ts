import { describe, it, expect, vi, beforeEach } from 'vitest';

import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { CompanyStatus } from '../generated/prisma/enums.js';
import type { AuthorizationProvider } from '../common/authorization.js';
import type { AdminRepository } from './admin.repository.js';
import type { AuditService } from '../audit/audit.service.js';
import { AdminService } from './admin.service.js';

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_ID = '22222222-2222-4222-8222-222222222222';
const COMPANY_ID = '33333333-3333-4333-8333-333333333333';

function makeCompany(overrides: Record<string, unknown> = {}) {
  return {
    id: COMPANY_ID,
    type: 'dealer',
    name: 'Dealer Co',
    status: CompanyStatus.pending,
    primaryUserId: OWNER_ID,
    verifiedAt: null,
    verifiedBy: null,
    suspendedAt: null,
    suspendedReason: null,
    deletedAt: null,
    ...overrides,
  };
}

describe('AdminService company verification', () => {
  let repository: {
    transaction: ReturnType<typeof vi.fn>;
    lockCompanyById: ReturnType<typeof vi.fn>;
    findActiveCompanyMembership: ReturnType<typeof vi.fn>;
    updateCompany: ReturnType<typeof vi.fn>;
  };
  let audit: { record: ReturnType<typeof vi.fn> };
  let authorization: { authorize: ReturnType<typeof vi.fn> };
  let tx: { marker: string };
  let service: AdminService;

  beforeEach(() => {
    repository = {
      transaction: vi.fn(),
      lockCompanyById: vi.fn(),
      findActiveCompanyMembership: vi.fn().mockResolvedValue(null),
      updateCompany: vi.fn(),
    };
    audit = { record: vi.fn().mockResolvedValue({}) };
    authorization = { authorize: vi.fn().mockReturnValue({ allowed: true }) };
    tx = { marker: 'tx' };
    repository.transaction.mockImplementation(async (operation: (client: unknown) => Promise<unknown>) => operation(tx));
    service = new AdminService(
      repository as unknown as AdminRepository,
      audit as unknown as AuditService,
      authorization as unknown as AuthorizationProvider,
    );
  });

  it('approves a pending company and audits the transition', async () => {
    const company = makeCompany();
    const updated = makeCompany({ status: CompanyStatus.verified, verifiedAt: new Date(), verifiedBy: ACTOR_ID });
    repository.lockCompanyById.mockResolvedValue(company);
    repository.updateCompany.mockResolvedValue(updated);

    const result = await service.approveCompany(ACTOR_ID, COMPANY_ID);

    expect(result).toBe(updated);
    expect(repository.updateCompany).toHaveBeenCalledWith(tx, COMPANY_ID, expect.objectContaining({ status: CompanyStatus.verified }));
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({
      actorUserId: ACTOR_ID,
      entityType: 'Company',
      entityId: COMPANY_ID,
      companyId: COMPANY_ID,
      before: expect.objectContaining({ status: CompanyStatus.pending }),
      after: expect.objectContaining({ status: CompanyStatus.verified }),
    }));
    expect(authorization.authorize).toHaveBeenCalledWith({
      actorUserId: ACTOR_ID,
      permission: 'dealer:moderate',
      companyId: null,
    });
  });

  it('denies an unauthorized approval before persistence', async () => {
    authorization.authorize.mockReturnValue({ allowed: false });

    await expect(service.approveCompany(ACTOR_ID, COMPANY_ID)).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.transaction).not.toHaveBeenCalled();
    expect(repository.updateCompany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('denies an approval when authorization cannot be verified', async () => {
    authorization.authorize.mockRejectedValue(new Error('down'));

    await expect(service.approveCompany(ACTOR_ID, COMPANY_ID)).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.transaction).not.toHaveBeenCalled();
  });

  it('rejects an invalid transition without mutation or audit', async () => {
    repository.lockCompanyById.mockResolvedValue(makeCompany({ status: CompanyStatus.verified }));

    await expect(service.approveCompany(ACTOR_ID, COMPANY_ID)).rejects.toBeInstanceOf(ConflictException);
    expect(repository.updateCompany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects a pending company with a reason and keeps the reason in audit', async () => {
    const company = makeCompany();
    const updated = makeCompany({ status: CompanyStatus.rejected });
    repository.lockCompanyById.mockResolvedValue(company);
    repository.updateCompany.mockResolvedValue(updated);

    await service.rejectCompany(ACTOR_ID, COMPANY_ID, 'Incomplete documents');

    expect(repository.updateCompany).toHaveBeenCalledWith(tx, COMPANY_ID, expect.objectContaining({ status: CompanyStatus.rejected }));
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({
      after: expect.objectContaining({ reason: 'Incomplete documents' }),
    }));
  });

  it('requires a reason for rejection', async () => {
    await expect(service.rejectCompany(ACTOR_ID, COMPANY_ID)).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(repository.transaction).not.toHaveBeenCalled();
  });

  it('suspends a verified company with a reason', async () => {
    const company = makeCompany({ status: CompanyStatus.verified });
    const updated = makeCompany({ status: CompanyStatus.suspended, suspendedReason: 'Compliance review' });
    repository.lockCompanyById.mockResolvedValue(company);
    repository.updateCompany.mockResolvedValue(updated);

    await service.suspendCompany(ACTOR_ID, COMPANY_ID, 'Compliance review');

    expect(repository.updateCompany).toHaveBeenCalledWith(tx, COMPANY_ID, expect.objectContaining({
      status: CompanyStatus.suspended,
      suspendedReason: 'Compliance review',
    }));
    expect(audit.record).toHaveBeenCalledOnce();
  });

  it('restores a suspended company', async () => {
    const company = makeCompany({ status: CompanyStatus.suspended, suspendedReason: 'review' });
    const updated = makeCompany({ status: CompanyStatus.verified, suspendedReason: null });
    repository.lockCompanyById.mockResolvedValue(company);
    repository.updateCompany.mockResolvedValue(updated);

    await service.restoreCompany(ACTOR_ID, COMPANY_ID);

    expect(repository.updateCompany).toHaveBeenCalledWith(tx, COMPANY_ID, expect.objectContaining({ status: CompanyStatus.verified }));
  });

  it('reconsiders a rejected company to pending', async () => {
    const company = makeCompany({ status: CompanyStatus.rejected });
    const updated = makeCompany({ status: CompanyStatus.pending });
    repository.lockCompanyById.mockResolvedValue(company);
    repository.updateCompany.mockResolvedValue(updated);

    await service.reconsiderCompany(ACTOR_ID, COMPANY_ID);

    expect(repository.updateCompany).toHaveBeenCalledWith(tx, COMPANY_ID, expect.objectContaining({ status: CompanyStatus.pending }));
  });

  it('prevents owner self-approval', async () => {
    repository.lockCompanyById.mockResolvedValue(makeCompany({ primaryUserId: ACTOR_ID }));

    await expect(service.approveCompany(ACTOR_ID, COMPANY_ID)).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.updateCompany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('prevents an active company member from moderating', async () => {
    repository.lockCompanyById.mockResolvedValue(makeCompany({ primaryUserId: OWNER_ID }));
    repository.findActiveCompanyMembership.mockResolvedValue({ id: 'member-1', status: 'active' });

    await expect(service.approveCompany(ACTOR_ID, COMPANY_ID)).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.updateCompany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('does not block a removed membership', async () => {
    const company = makeCompany({ status: CompanyStatus.verified });
    const updated = makeCompany({ status: CompanyStatus.suspended, suspendedReason: 'review' });
    repository.lockCompanyById.mockResolvedValue(company);
    repository.findActiveCompanyMembership.mockResolvedValue(null);
    repository.updateCompany.mockResolvedValue(updated);

    await service.suspendCompany(ACTOR_ID, COMPANY_ID, 'review');

    expect(repository.updateCompany).toHaveBeenCalledOnce();
  });

  it('returns not found for a missing company', async () => {
    repository.lockCompanyById.mockResolvedValue(null);

    await expect(service.approveCompany(ACTOR_ID, COMPANY_ID)).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.updateCompany).not.toHaveBeenCalled();
  });

  it('returns not found for a deleted company', async () => {
    repository.lockCompanyById.mockResolvedValue(makeCompany({ deletedAt: new Date() }));

    await expect(service.approveCompany(ACTOR_ID, COMPANY_ID)).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.updateCompany).not.toHaveBeenCalled();
  });

  it('propagates audit failure so the transaction can roll back', async () => {
    const company = makeCompany();
    const updated = makeCompany({ status: CompanyStatus.verified });
    repository.lockCompanyById.mockResolvedValue(company);
    repository.updateCompany.mockResolvedValue(updated);
    const failure = new Error('audit insert failed');
    audit.record.mockRejectedValue(failure);

    await expect(service.approveCompany(ACTOR_ID, COMPANY_ID)).rejects.toBe(failure);
    expect(audit.record).toHaveBeenCalledOnce();
  });

  it('supports object input with reason', async () => {
    const company = makeCompany();
    const updated = makeCompany({ status: CompanyStatus.rejected });
    repository.lockCompanyById.mockResolvedValue(company);
    repository.updateCompany.mockResolvedValue(updated);

    await service.rejectCompany(ACTOR_ID, { companyId: COMPANY_ID, reason: 'Missing STIR' });

    expect(repository.updateCompany).toHaveBeenCalledOnce();
  });

  it('checks wrong scope through platform authorization', async () => {
    authorization.authorize.mockImplementation(async (request) => {
      if (request.companyId !== null) return { allowed: false };
      return { allowed: true };
    });
    const company = makeCompany();
    const updated = makeCompany({ status: CompanyStatus.verified });
    repository.lockCompanyById.mockResolvedValue(company);
    repository.updateCompany.mockResolvedValue(updated);

    await service.approveCompany(ACTOR_ID, COMPANY_ID);

    expect(authorization.authorize).toHaveBeenCalledWith(expect.objectContaining({ companyId: null }));
  });

  describe('dealer-only moderation enforcement (ODR-ADMIN-06)', () => {
    type ModerationCase = {
      readonly name: string;
      readonly source: CompanyStatus;
      readonly resulting: CompanyStatus;
      readonly invalidSource: CompanyStatus;
      readonly auditAction: string;
      readonly run: (target: AdminService) => Promise<unknown>;
    };

    const CASES: readonly ModerationCase[] = [
      {
        name: 'approve',
        source: CompanyStatus.pending,
        resulting: CompanyStatus.verified,
        invalidSource: CompanyStatus.verified,
        auditAction: 'admin.company.verified',
        run: (target) => target.approveCompany(ACTOR_ID, COMPANY_ID),
      },
      {
        name: 'reject',
        source: CompanyStatus.pending,
        resulting: CompanyStatus.rejected,
        invalidSource: CompanyStatus.rejected,
        auditAction: 'admin.company.rejected',
        run: (target) => target.rejectCompany(ACTOR_ID, COMPANY_ID, 'Incomplete documents'),
      },
      {
        name: 'suspend',
        source: CompanyStatus.verified,
        resulting: CompanyStatus.suspended,
        invalidSource: CompanyStatus.pending,
        auditAction: 'admin.company.suspended',
        run: (target) => target.suspendCompany(ACTOR_ID, COMPANY_ID, 'Compliance review'),
      },
      {
        name: 'restore',
        source: CompanyStatus.suspended,
        resulting: CompanyStatus.verified,
        invalidSource: CompanyStatus.rejected,
        auditAction: 'admin.company.restored',
        run: (target) => target.restoreCompany(ACTOR_ID, COMPANY_ID),
      },
      {
        name: 'reconsider',
        source: CompanyStatus.rejected,
        resulting: CompanyStatus.pending,
        invalidSource: CompanyStatus.verified,
        auditAction: 'admin.company.reconsidered',
        run: (target) => target.reconsiderCompany(ACTOR_ID, COMPANY_ID),
      },
    ];

    it.each(CASES)('$name rejects a non-dealer company with a valid source status as 404', async (testCase) => {
      repository.lockCompanyById.mockResolvedValue(
        makeCompany({
          type: 'store',
          status: testCase.source,
          // Even a would-be self-moderator and active member must get the
          // generic 404: the type check runs before ownership/membership reads.
          primaryUserId: ACTOR_ID,
        }),
      );
      repository.findActiveCompanyMembership.mockResolvedValue({ id: 'member-1', status: 'active' });
      repository.updateCompany.mockResolvedValue(makeCompany());

      await expect(testCase.run(service)).rejects.toBeInstanceOf(NotFoundException);

      expect(repository.findActiveCompanyMembership).not.toHaveBeenCalled();
      expect(repository.updateCompany).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it.each(CASES)('$name rejects a missing company as 404 without mutation or audit', async (testCase) => {
      repository.lockCompanyById.mockResolvedValue(null);

      await expect(testCase.run(service)).rejects.toBeInstanceOf(NotFoundException);

      expect(repository.updateCompany).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it.each(CASES)('$name rejects a soft-deleted dealer as 404 without mutation or audit', async (testCase) => {
      repository.lockCompanyById.mockResolvedValue(
        makeCompany({ status: testCase.source, deletedAt: new Date() }),
      );

      await expect(testCase.run(service)).rejects.toBeInstanceOf(NotFoundException);

      expect(repository.updateCompany).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it.each(CASES)('$name rejects an invalid source status with 409 and no mutation', async (testCase) => {
      repository.lockCompanyById.mockResolvedValue(
        makeCompany({ status: testCase.invalidSource }),
      );

      await expect(testCase.run(service)).rejects.toBeInstanceOf(ConflictException);

      expect(repository.updateCompany).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it.each(CASES)('$name denies self-moderation with 403 and no mutation', async (testCase) => {
      repository.lockCompanyById.mockResolvedValue(
        makeCompany({ status: testCase.source, primaryUserId: ACTOR_ID }),
      );

      await expect(testCase.run(service)).rejects.toBeInstanceOf(ForbiddenException);

      expect(repository.updateCompany).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it.each(CASES)('$name denies an active company member with 403 and no mutation', async (testCase) => {
      repository.lockCompanyById.mockResolvedValue(
        makeCompany({ status: testCase.source, primaryUserId: OWNER_ID }),
      );
      repository.findActiveCompanyMembership.mockResolvedValue({ id: 'member-1', status: 'active' });

      await expect(testCase.run(service)).rejects.toBeInstanceOf(ForbiddenException);

      expect(repository.updateCompany).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it.each(CASES)('$name denies a caller without dealer:moderate before any transaction', async (testCase) => {
      authorization.authorize.mockReturnValue({ allowed: false });

      await expect(testCase.run(service)).rejects.toBeInstanceOf(ForbiddenException);

      expect(repository.transaction).not.toHaveBeenCalled();
      expect(repository.updateCompany).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
      expect(authorization.authorize).toHaveBeenCalledWith({
        actorUserId: ACTOR_ID,
        permission: 'dealer:moderate',
        companyId: null,
      });
    });

    it.each(CASES)('$name mutates a valid dealer and records the expected audit action', async (testCase) => {
      repository.lockCompanyById.mockResolvedValue(
        makeCompany({ status: testCase.source, primaryUserId: OWNER_ID }),
      );
      repository.updateCompany.mockResolvedValue(
        makeCompany({ status: testCase.resulting, primaryUserId: OWNER_ID }),
      );

      await testCase.run(service);

      expect(repository.updateCompany).toHaveBeenCalledWith(
        tx,
        COMPANY_ID,
        expect.objectContaining({ status: testCase.resulting }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          actorUserId: ACTOR_ID,
          action: testCase.auditAction,
          entityType: 'Company',
          entityId: COMPANY_ID,
          companyId: COMPANY_ID,
          before: expect.objectContaining({ status: testCase.source }),
          after: expect.objectContaining({ status: testCase.resulting }),
        }),
      );
    });
  });
});
