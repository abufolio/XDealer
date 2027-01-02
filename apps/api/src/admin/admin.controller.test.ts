import { describe, expect, it, vi } from 'vitest';

import { CompanyStatus, CompanyType } from '../generated/prisma/enums.js';
import type { Company } from '../generated/prisma/client.js';
import { AdminController } from './admin.controller.js';
import type { AdminService } from './admin.service.js';

const AUTH = {
  userId: '11111111-1111-4111-8111-111111111111',
  sessionId: '22222222-2222-4222-8222-222222222222',
};

function makeService() {
  return {
    approveCompany: vi.fn(),
    rejectCompany: vi.fn(),
    suspendCompany: vi.fn(),
    restoreCompany: vi.fn(),
    reconsiderCompany: vi.fn(),
  } as unknown as AdminService;
}

/**
 * Synthetic entity with realistic sensitive-looking values and unexpected
 * fields. The controller must return only the allowlisted `id` and `status`.
 */
function makeSensitiveCompany(status: CompanyStatus, overrides: Record<string, unknown> = {}) {
  return {
    id: 'company-1',
    type: CompanyType.dealer,
    name: 'Dealer Co',
    stir: 'marker-stir-secret',
    legalAddress: 'marker-legal-address-secret',
    phone: '+998901112233',
    telegramUsername: 'marker_telegram_secret',
    telegramId: 'marker-telegram-id-secret',
    primaryUserId: 'marker-primary-user-secret',
    verifiedBy: 'marker-verifier-secret',
    suspendedReason: 'marker-suspension-reason-secret',
    status,
    deletedAt: null,
    auditMetadata: { marker: 'marker-audit-secret' },
    internalNotes: 'marker-internal-note-secret',
    ...overrides,
  } as unknown as Company;
}

describe('AdminController', () => {
  it('approves using the authenticated principal only and returns the minimal DTO', async () => {
    const service = makeService();
    const controller = new AdminController(service);
    const company = makeSensitiveCompany(CompanyStatus.verified);
    (service.approveCompany as ReturnType<typeof vi.fn>).mockResolvedValue(company);

    const result = await controller.approve(AUTH, 'company-1', { reason: 'ok' });

    expect(service.approveCompany).toHaveBeenCalledWith(AUTH.userId, 'company-1', 'ok');
    expect(result).toEqual({ data: { id: 'company-1', status: CompanyStatus.verified } });
    expect(Object.keys(result.data).sort()).toEqual(['id', 'status']);
    expect(JSON.stringify(result)).not.toContain('marker-');
  });

  it('rejects using the authenticated principal only and returns the minimal DTO', async () => {
    const service = makeService();
    const controller = new AdminController(service);
    const company = makeSensitiveCompany(CompanyStatus.rejected);
    (service.rejectCompany as ReturnType<typeof vi.fn>).mockResolvedValue(company);

    const result = await controller.reject(AUTH, 'company-1', { reason: 'bad' });

    expect(service.rejectCompany).toHaveBeenCalledWith(AUTH.userId, 'company-1', 'bad');
    expect(result).toEqual({ data: { id: 'company-1', status: CompanyStatus.rejected } });
    expect(Object.keys(result.data).sort()).toEqual(['id', 'status']);
    expect(JSON.stringify(result)).not.toContain('marker-');
  });

  it('suspends using the authenticated principal only and returns the minimal DTO', async () => {
    const service = makeService();
    const controller = new AdminController(service);
    const company = makeSensitiveCompany(CompanyStatus.suspended);
    (service.suspendCompany as ReturnType<typeof vi.fn>).mockResolvedValue(company);

    const result = await controller.suspend(AUTH, 'company-1', { reason: 'review' });

    expect(service.suspendCompany).toHaveBeenCalledWith(AUTH.userId, 'company-1', 'review');
    expect(result).toEqual({ data: { id: 'company-1', status: CompanyStatus.suspended } });
    expect(Object.keys(result.data).sort()).toEqual(['id', 'status']);
    expect(JSON.stringify(result)).not.toContain('marker-');
  });

  it('restores using the authenticated principal only and returns the minimal DTO', async () => {
    const service = makeService();
    const controller = new AdminController(service);
    const company = makeSensitiveCompany(CompanyStatus.verified);
    (service.restoreCompany as ReturnType<typeof vi.fn>).mockResolvedValue(company);

    const result = await controller.restore(AUTH, 'company-1', {});

    expect(service.restoreCompany).toHaveBeenCalledWith(AUTH.userId, 'company-1', undefined);
    expect(result).toEqual({ data: { id: 'company-1', status: CompanyStatus.verified } });
    expect(Object.keys(result.data).sort()).toEqual(['id', 'status']);
    expect(JSON.stringify(result)).not.toContain('marker-');
  });

  it('reconsiders using the authenticated principal only and returns the minimal DTO', async () => {
    const service = makeService();
    const controller = new AdminController(service);
    const company = makeSensitiveCompany(CompanyStatus.pending);
    (service.reconsiderCompany as ReturnType<typeof vi.fn>).mockResolvedValue(company);

    const result = await controller.reconsider(AUTH, 'company-1', {});

    expect(service.reconsiderCompany).toHaveBeenCalledWith(AUTH.userId, 'company-1', undefined);
    expect(result).toEqual({ data: { id: 'company-1', status: CompanyStatus.pending } });
    expect(Object.keys(result.data).sort()).toEqual(['id', 'status']);
    expect(JSON.stringify(result)).not.toContain('marker-');
  });
});
