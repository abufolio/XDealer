import { describe, expect, it, vi } from 'vitest';

import { CompanyStatus } from '../generated/prisma/enums.js';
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

describe('AdminController', () => {
  it('approves using the authenticated principal only', async () => {
    const service = makeService();
    const controller = new AdminController(service);
    const company = { id: 'company-1', status: CompanyStatus.verified } as unknown as Company;
    (service.approveCompany as ReturnType<typeof vi.fn>).mockResolvedValue(company);

    const result = await controller.approve(AUTH, 'company-1', { reason: 'ok' });

    expect(service.approveCompany).toHaveBeenCalledWith(AUTH.userId, 'company-1', 'ok');
    expect(result).toEqual({ data: company });
  });

  it('rejects using the authenticated principal only', async () => {
    const service = makeService();
    const controller = new AdminController(service);
    const company = { id: 'company-1', status: CompanyStatus.rejected } as unknown as Company;
    (service.rejectCompany as ReturnType<typeof vi.fn>).mockResolvedValue(company);

    const result = await controller.reject(AUTH, 'company-1', { reason: 'bad' });

    expect(service.rejectCompany).toHaveBeenCalledWith(AUTH.userId, 'company-1', 'bad');
    expect(result).toEqual({ data: company });
  });

  it('suspends using the authenticated principal only', async () => {
    const service = makeService();
    const controller = new AdminController(service);
    const company = { id: 'company-1', status: CompanyStatus.suspended } as unknown as Company;
    (service.suspendCompany as ReturnType<typeof vi.fn>).mockResolvedValue(company);

    const result = await controller.suspend(AUTH, 'company-1', { reason: 'review' });

    expect(service.suspendCompany).toHaveBeenCalledWith(AUTH.userId, 'company-1', 'review');
    expect(result).toEqual({ data: company });
  });

  it('restores using the authenticated principal only', async () => {
    const service = makeService();
    const controller = new AdminController(service);
    const company = { id: 'company-1', status: CompanyStatus.verified } as unknown as Company;
    (service.restoreCompany as ReturnType<typeof vi.fn>).mockResolvedValue(company);

    const result = await controller.restore(AUTH, 'company-1', {});

    expect(service.restoreCompany).toHaveBeenCalledWith(AUTH.userId, 'company-1', undefined);
    expect(result).toEqual({ data: company });
  });

  it('reconsiders using the authenticated principal only', async () => {
    const service = makeService();
    const controller = new AdminController(service);
    const company = { id: 'company-1', status: CompanyStatus.pending } as unknown as Company;
    (service.reconsiderCompany as ReturnType<typeof vi.fn>).mockResolvedValue(company);

    const result = await controller.reconsider(AUTH, 'company-1', {});

    expect(service.reconsiderCompany).toHaveBeenCalledWith(AUTH.userId, 'company-1', undefined);
    expect(result).toEqual({ data: company });
  });
});
