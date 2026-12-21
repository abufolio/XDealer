import { beforeEach, describe, expect, it, vi } from 'vitest';

import { UnprocessableEntityException } from '@nestjs/common';

import type { AuditService } from '../audit/audit.service.js';
import type { AdminRepository } from './admin.repository.js';
import { AdminMembershipGrantCleanup } from './admin.membership-grant-cleanup.js';
import { PROVISIONAL_ADMIN_AUDIT_ACTIONS } from './admin.audit.js';

const USER_ID = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
const COMPANY_ID = 'cccccccc-dddd-4eee-8fff-aaaaaaaaaaaa';
const ACTOR_ID = 'dddddddd-eeee-4fff-8aaa-bbbbbbbbbbbb';
const GRANT_A = '11111111-aaaa-4bbb-8ccc-dddddddddddd';
const GRANT_B = '22222222-bbbb-4ccc-8ddd-eeeeeeeeeeee';

function makeGrantRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: GRANT_A,
    userId: USER_ID,
    permissionId: '55555555-5555-4555-8555-555555555555',
    companyId: COMPANY_ID,
    grantedBy: ACTOR_ID,
    reason: 'support',
    expiresAt: new Date('2099-01-01T00:00:00.000Z'),
    revokedAt: null,
    revokedBy: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('AdminMembershipGrantCleanup', () => {
  let repository: {
    lockMembership: ReturnType<typeof vi.fn>;
    findActiveCompanyScopedGrantIds: ReturnType<typeof vi.fn>;
    lockUserPermissionById: ReturnType<typeof vi.fn>;
    updateUserPermission: ReturnType<typeof vi.fn>;
    transaction: ReturnType<typeof vi.fn>;
  };
  let audit: { record: ReturnType<typeof vi.fn> };
  let tx: { marker: string; $transaction: ReturnType<typeof vi.fn> };
  let service: AdminMembershipGrantCleanup;

  beforeEach(() => {
    repository = {
      lockMembership: vi.fn(),
      findActiveCompanyScopedGrantIds: vi.fn(),
      lockUserPermissionById: vi.fn(),
      updateUserPermission: vi.fn(),
      transaction: vi.fn(),
    };
    audit = { record: vi.fn().mockResolvedValue({}) };
    tx = { marker: 'caller-transaction', $transaction: vi.fn() };
    service = new AdminMembershipGrantCleanup(
      repository as unknown as AdminRepository,
      audit as unknown as AuditService,
    );
  });

  function arrangeTwoCanonicalRows(): void {
    const grantA = makeGrantRow({ id: GRANT_A });
    const grantB = makeGrantRow({ id: GRANT_B });
    repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'removed' });
    repository.findActiveCompanyScopedGrantIds.mockResolvedValue([GRANT_B, GRANT_A]);
    repository.lockUserPermissionById.mockImplementation(async (_tx: unknown, id: string) =>
      id === GRANT_A ? grantA : grantB,
    );
    repository.updateUserPermission.mockImplementation(
      async (_tx: unknown, id: string, data: Record<string, unknown>) => ({
        ...(id === GRANT_A ? grantA : grantB),
        ...data,
      }),
    );
  }

  it('canonicalizes uppercase UUID inputs and revokes every matching canonical grant row', async () => {
    arrangeTwoCanonicalRows();

    const count = await service.revokeCompanyScopedGrants(
      USER_ID.toUpperCase(),
      COMPANY_ID.toUpperCase(),
      ACTOR_ID.toUpperCase(),
      tx as never,
    );

    expect(count).toBe(2);
    expect(repository.lockMembership).toHaveBeenCalledWith(
      tx,
      COMPANY_ID,
      USER_ID,
      'share',
    );
    expect(repository.findActiveCompanyScopedGrantIds).toHaveBeenCalledWith(
      tx,
      USER_ID,
      COMPANY_ID,
    );
    expect(repository.lockUserPermissionById.mock.calls.map((call) => call[1])).toEqual([
      GRANT_A,
      GRANT_B,
    ]);
    expect(
      repository.lockUserPermissionById.mock.calls.every((call) => call[0] === tx),
    ).toBe(true);
    expect(repository.updateUserPermission).toHaveBeenCalledTimes(2);
    expect(repository.updateUserPermission.mock.calls.map((call) => call[1])).toEqual([
      GRANT_A,
      GRANT_B,
    ]);
    for (const call of repository.updateUserPermission.mock.calls) {
      expect(call[0]).toBe(tx);
      expect(call[2]).toMatchObject({ revokedBy: ACTOR_ID });
      expect(call[2]?.['revokedAt']).toBeInstanceOf(Date);
    }
    expect(audit.record).toHaveBeenCalledTimes(2);
    for (const call of audit.record.mock.calls) {
      expect(call[0]).toBe(tx);
      expect(call[1]).toMatchObject({
        actorUserId: ACTOR_ID,
        companyId: COMPANY_ID,
        action: PROVISIONAL_ADMIN_AUDIT_ACTIONS.permissionRevoked,
      });
    }
    expect(repository.lockMembership.mock.invocationCallOrder[0]).toBeLessThan(
      repository.findActiveCompanyScopedGrantIds.mock.invocationCallOrder[0] ?? 0,
    );
    expect(repository.findActiveCompanyScopedGrantIds.mock.invocationCallOrder[0]).toBeLessThan(
      repository.lockUserPermissionById.mock.invocationCallOrder[0] ?? 0,
    );
    expect(repository.transaction).not.toHaveBeenCalled();
    expect(tx.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['uppercase user UUID', USER_ID.toUpperCase(), COMPANY_ID, ACTOR_ID],
    ['uppercase company UUID', USER_ID, COMPANY_ID.toUpperCase(), ACTOR_ID],
    ['uppercase actor UUID', USER_ID, COMPANY_ID, ACTOR_ID.toUpperCase()],
    [
      'mixed-case user and company UUIDs together',
      'BbBbBbBb-CcCc-4dDd-8eEe-FfFfFfFfFfFf',
      'cCcCcCcC-dDdD-4eEe-8fFf-AaAaAaAaAaAa',
      'dDdDdDdD-eEeE-4fFf-8aAa-BbBbBbBbBbBb',
    ],
  ])('revokes all matching canonical grant rows with %s', async (_name, userId, companyId, actorId) => {
    arrangeTwoCanonicalRows();

    const count = await service.revokeCompanyScopedGrants(
      userId,
      companyId,
      actorId,
      tx as never,
    );

    expect(count).toBe(2);
    expect(repository.lockMembership).toHaveBeenCalledWith(
      tx,
      COMPANY_ID,
      USER_ID,
      'share',
    );
    expect(repository.findActiveCompanyScopedGrantIds).toHaveBeenCalledWith(
      tx,
      USER_ID,
      COMPANY_ID,
    );
    expect(repository.updateUserPermission).toHaveBeenCalledTimes(2);
    expect(repository.updateUserPermission.mock.calls.map((call) => call[1])).toEqual([
      GRANT_A,
      GRANT_B,
    ]);
    expect(audit.record).toHaveBeenCalledTimes(2);
  });

  it('canonicalizes a database row returned with mixed-case UUID strings', async () => {
    const grant = makeGrantRow({
      id: GRANT_A,
      userId: USER_ID.toUpperCase(),
      companyId: COMPANY_ID.toUpperCase(),
    });
    repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'removed' });
    repository.findActiveCompanyScopedGrantIds.mockResolvedValue([GRANT_A]);
    repository.lockUserPermissionById.mockResolvedValue(grant);
    repository.updateUserPermission.mockResolvedValue({
      ...grant,
      revokedAt: new Date(),
      revokedBy: ACTOR_ID,
    });

    const count = await service.revokeCompanyScopedGrants(
      USER_ID,
      COMPANY_ID,
      ACTOR_ID,
      tx as never,
    );

    expect(count).toBe(1);
    expect(repository.updateUserPermission).toHaveBeenCalledOnce();
    expect(audit.record).toHaveBeenCalledOnce();
  });

  it.each([
    ['userId', { userId: 'not-a-uuid' }],
    ['companyId', { companyId: 'not-a-uuid' }],
    ['actorId', { actorId: 'not-a-uuid' }],
  ] as const)('rejects malformed %s before locks', async (_name, overrides) => {
    const args = {
      userId: USER_ID,
      companyId: COMPANY_ID,
      actorId: ACTOR_ID,
      ...overrides,
    };

    await expect(
      service.revokeCompanyScopedGrants(
        args.userId,
        args.companyId,
        args.actorId,
        tx as never,
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(repository.lockMembership).not.toHaveBeenCalled();
    expect(repository.findActiveCompanyScopedGrantIds).not.toHaveBeenCalled();
  });

  it('skips a revoked, missing, foreign-user or foreign-company row after locking', async () => {
    const active = makeGrantRow({ id: GRANT_A });
    const revoked = makeGrantRow({
      id: GRANT_B,
      revokedAt: new Date(),
      revokedBy: ACTOR_ID,
    });
    const foreign = makeGrantRow({
      id: '33333333-3333-4333-8333-333333333333',
      userId: 'eeeeeeee-ffff-4aaa-8bbb-cccccccccccc',
    });
    repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'removed' });
    repository.findActiveCompanyScopedGrantIds.mockResolvedValue([
      GRANT_A,
      GRANT_B,
      foreign.id as string,
      '44444444-4444-4444-8444-444444444444',
    ]);
    repository.lockUserPermissionById
      .mockResolvedValueOnce(active)
      .mockResolvedValueOnce(revoked)
      .mockResolvedValueOnce(foreign)
      .mockResolvedValueOnce(null);
    repository.updateUserPermission.mockResolvedValue({
      ...active,
      revokedAt: new Date(),
      revokedBy: ACTOR_ID,
    });

    const count = await service.revokeCompanyScopedGrants(
      USER_ID,
      COMPANY_ID,
      ACTOR_ID,
      tx as never,
    );

    expect(count).toBe(1);
    expect(repository.updateUserPermission).toHaveBeenCalledOnce();
    expect(repository.updateUserPermission).toHaveBeenCalledWith(
      tx,
      GRANT_A,
      expect.objectContaining({ revokedBy: ACTOR_ID }),
    );
    expect(audit.record).toHaveBeenCalledOnce();
    expect(audit.record.mock.calls[0]?.[0]).toBe(tx);
  });

  it('is idempotent when no active company-scoped grant exists', async () => {
    repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'removed' });
    repository.findActiveCompanyScopedGrantIds.mockResolvedValue([]);

    await expect(
      service.revokeCompanyScopedGrants(USER_ID, COMPANY_ID, ACTOR_ID, tx as never),
    ).resolves.toBe(0);

    expect(repository.updateUserPermission).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(repository.transaction).not.toHaveBeenCalled();
  });

  it('propagates audit failure unchanged without opening a nested transaction', async () => {
    const grant = makeGrantRow();
    const failure = new Error('audit insert failed');
    repository.lockMembership.mockResolvedValue({ id: 'member-1', status: 'removed' });
    repository.findActiveCompanyScopedGrantIds.mockResolvedValue([GRANT_A]);
    repository.lockUserPermissionById.mockResolvedValue(grant);
    repository.updateUserPermission.mockResolvedValue({
      ...grant,
      revokedAt: new Date(),
      revokedBy: ACTOR_ID,
    });
    audit.record.mockRejectedValue(failure);

    await expect(
      service.revokeCompanyScopedGrants(USER_ID, COMPANY_ID, ACTOR_ID, tx as never),
    ).rejects.toBe(failure);

    expect(repository.transaction).not.toHaveBeenCalled();
    expect(tx.$transaction).not.toHaveBeenCalled();
  });
});
