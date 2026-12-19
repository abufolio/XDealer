import { describe, expect, it, vi } from 'vitest';

import { UnauthorizedException } from '@nestjs/common';

import { CompanyType } from '../generated/prisma/enums.js';
import type { Company } from '../generated/prisma/client.js';
import { AUTH_CONTEXT_KEY, requireAuthContext } from '../common/auth-context.js';
import { CompaniesController } from './companies.controller.js';
import type { CompaniesService } from './companies.service.js';
import type { CreateCompanyDto } from './dto/create-company.dto.js';
import type { ListCompaniesQueryDto } from './dto/list-companies-query.dto.js';
import type { UpdateCompanyDto } from './dto/update-company.dto.js';

function makeService() {
  return {
    createCompany: vi.fn(),
    getCompany: vi.fn(),
    listCompanies: vi.fn(),
    updateCompany: vi.fn(),
  } as unknown as CompaniesService;
}

describe('CompaniesController', () => {
  it('creates a company through the authenticated user', async () => {
    const service = makeService();
    const controller = new CompaniesController(service);
    const company = { id: 'company-1' } as unknown as Company;
    (service.createCompany as ReturnType<typeof vi.fn>).mockResolvedValue(company);
    const auth = { userId: 'user-1' };
    const body = { type: CompanyType.store, name: 'Store Co' } as CreateCompanyDto;

    const result = await controller.create(auth, body);

    expect(service.createCompany).toHaveBeenCalledWith('user-1', body);
    expect(result).toEqual({ data: company });
  });

  it('returns a paginated company list', async () => {
    const service = makeService();
    const controller = new CompaniesController(service);
    const page = {
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    };
    (service.listCompanies as ReturnType<typeof vi.fn>).mockResolvedValue(page);
    const auth = { userId: 'user-1' };
    const query = { page: 1, limit: 20 } as ListCompaniesQueryDto;

    const result = await controller.list(auth, query);

    expect(service.listCompanies).toHaveBeenCalledWith('user-1', query);
    expect(result).toBe(page);
  });

  it('returns one company by id', async () => {
    const service = makeService();
    const controller = new CompaniesController(service);
    const company = { id: 'company-1' } as unknown as Company;
    (service.getCompany as ReturnType<typeof vi.fn>).mockResolvedValue(company);
    const auth = { userId: 'user-1' };

    const result = await controller.getById(auth, 'company-1');

    expect(service.getCompany).toHaveBeenCalledWith('user-1', 'company-1');
    expect(result).toEqual({ data: company });
  });

  it('updates a company through the authenticated user', async () => {
    const service = makeService();
    const controller = new CompaniesController(service);
    const company = { id: 'company-1', name: 'Updated' } as unknown as Company;
    (service.updateCompany as ReturnType<typeof vi.fn>).mockResolvedValue(company);
    const auth = { userId: 'user-1' };
    const body = { name: 'Updated' } as UpdateCompanyDto;

    const result = await controller.update(auth, 'company-1', body);

    expect(service.updateCompany).toHaveBeenCalledWith('user-1', 'company-1', body);
    expect(result).toEqual({ data: company });
  });
});

describe('requireAuthContext', () => {
  it('rejects a request without an auth context', () => {
    try {
      requireAuthContext({});
      throw new Error('expected rejection');
    } catch (caught) {
      expect(caught).toBeInstanceOf(UnauthorizedException);
      expect((caught as UnauthorizedException).getStatus()).toBe(401);
      expect((caught as UnauthorizedException).getResponse()).toMatchObject({
        code: 'AUTH_INVALID_TOKEN',
      });
    }
  });

  it('returns a valid auth context', () => {
    const context = { userId: 'user-1' };
    const carrier = Object.create(null) as Record<symbol, unknown>;
    carrier[AUTH_CONTEXT_KEY] = context;

    expect(requireAuthContext(carrier)).toBe(context);
  });
});
