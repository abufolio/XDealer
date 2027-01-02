import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BadRequestException, ConflictException, NotFoundException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';

import { Prisma } from '../generated/prisma/client.js';
import type { Company } from '../generated/prisma/client.js';
import type { CompaniesRepository } from './companies.repository.js';
import { CompaniesService } from './companies.service.js';
import type { CreateCompanyDto } from './dto/create-company.dto.js';
import type { ListCompaniesQueryDto } from './dto/list-companies-query.dto.js';
import type { UpdateCompanyDto } from './dto/update-company.dto.js';

type MockRepository = {
  create: ReturnType<typeof vi.fn>;
  findByIdForUser: ReturnType<typeof vi.fn>;
  findPageForUser: ReturnType<typeof vi.fn>;
  updateForUser: ReturnType<typeof vi.fn>;
  transaction: ReturnType<typeof vi.fn>;
};

function makeRepository(): MockRepository {
  return {
    create: vi.fn(),
    findByIdForUser: vi.fn(),
    findPageForUser: vi.fn(),
    updateForUser: vi.fn(),
    transaction: vi.fn(async (operation: (tx: unknown) => Promise<unknown>) => operation(undefined)),
  };
}

describe('CompaniesService', () => {
  let repository: MockRepository;
  let service: CompaniesService;

  beforeEach(() => {
    repository = makeRepository();
    service = new CompaniesService(repository as unknown as CompaniesRepository);
  });

  it('creates a store company with pending status and owner id', async () => {
    const created = { id: 'company-1', type: 'store', name: 'Store Co' } as unknown as Company;
    repository.create.mockResolvedValue(created);

    const result = await service.createCompany('user-1', {
      type: 'store',
      name: 'Store Co',
    } as CreateCompanyDto);

    expect(result).toBe(created);
    expect(repository.create).toHaveBeenCalledOnce();
    const [data] = repository.create.mock.calls[0] as [Prisma.CompanyUncheckedCreateInput];
    expect(data).toMatchObject({
      type: 'store',
      name: 'Store Co',
      status: 'pending',
      primaryUserId: 'user-1',
      stir: null,
      legalAddress: null,
      regionId: null,
      districtId: null,
      logoUrl: null,
      description: null,
    });
    expect(data.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  });

  it('creates a dealer company when STIR is present', async () => {
    const created = { id: 'company-2' } as unknown as Company;
    repository.create.mockResolvedValue(created);

    await service.createCompany('user-1', {
      type: 'dealer',
      name: 'Dealer Co',
      stir: '123456789',
    } as CreateCompanyDto);

    expect(repository.create).toHaveBeenCalledOnce();
    const [data] = repository.create.mock.calls[0] as [Prisma.CompanyUncheckedCreateInput];
    expect(data.stir).toBe('123456789');
  });

  it('rejects a dealer company without STIR', async () => {
    await expect(
      service.createCompany('user-1', {
        type: 'dealer',
        name: 'Dealer Co',
      } as CreateCompanyDto),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(repository.create).not.toHaveBeenCalled();
  });

  it('maps a Prisma unique violation to 409', async () => {
    const error = new Prisma.PrismaClientKnownRequestError('duplicate', {
      code: 'P2002',
      clientVersion: '7.10.1',
    });
    repository.create.mockRejectedValue(error);

    try {
      await service.createCompany('user-1', {
        type: 'store',
        name: 'Store Co',
      } as CreateCompanyDto);
      throw new Error('expected rejection');
    } catch (caught) {
      expect(caught).toBeInstanceOf(ConflictException);
      expect((caught as { status?: number }).status ?? (caught as { getStatus?: () => number }).getStatus?.()).toBe(409);
    }
  });

  it('maps a Prisma foreign-key violation to 409', async () => {
    const error = new Prisma.PrismaClientKnownRequestError('foreign key', {
      code: 'P2003',
      clientVersion: '7.10.1',
    });
    repository.create.mockRejectedValue(error);

    try {
      await service.createCompany('user-1', {
        type: 'store',
        name: 'Store Co',
      } as CreateCompanyDto);
      throw new Error('expected rejection');
    } catch (caught) {
      expect(caught).toBeInstanceOf(ConflictException);
    }
  });

  it('maps a Prisma initialization error to 503', async () => {
    const error = new Prisma.PrismaClientInitializationError('down', '7.10.1');
    repository.create.mockRejectedValue(error);

    try {
      await service.createCompany('user-1', {
        type: 'store',
        name: 'Store Co',
      } as CreateCompanyDto);
      throw new Error('expected rejection');
    } catch (caught) {
      expect(caught).toBeInstanceOf(ServiceUnavailableException);
    }
  });

  it('rethrows unknown Prisma errors', async () => {
    const error = new Error('boom');
    repository.create.mockRejectedValue(error);

    await expect(
      service.createCompany('user-1', {
        type: 'store',
        name: 'Store Co',
      } as CreateCompanyDto),
    ).rejects.toBe(error);
  });

  it('returns a company found for the user', async () => {
    const company = { id: 'company-1' } as unknown as Company;
    repository.findByIdForUser.mockResolvedValue(company);

    const result = await service.getCompany('user-1', 'company-1');
    expect(result).toBe(company);
    expect(repository.findByIdForUser).toHaveBeenCalledWith('user-1', 'company-1');
  });

  it('throws 404 for a company outside the user tenant', async () => {
    repository.findByIdForUser.mockResolvedValue(null);

    try {
      await service.getCompany('user-2', 'company-1');
      throw new Error('expected rejection');
    } catch (caught) {
      expect(caught).toBeInstanceOf(NotFoundException);
    }
    expect(repository.findByIdForUser).toHaveBeenCalledWith('user-2', 'company-1');
  });

  it('returns pagination metadata for a page', async () => {
    const items = [{ id: 'company-1' }] as unknown as Company[];
    repository.findPageForUser.mockResolvedValue({ items, total: 45 });

    const result = await service.listCompanies('user-1', {
      page: 2,
      limit: 20,
    } as ListCompaniesQueryDto);

    expect(repository.findPageForUser).toHaveBeenCalledWith('user-1', {
      skip: 20,
      take: 20,
    });
    expect(result).toEqual({
      data: items,
      meta: { page: 2, limit: 20, total: 45, totalPages: 3 },
    });
  });

  it('uses defaults and zero pages when the list is empty', async () => {
    repository.findPageForUser.mockResolvedValue({ items: [], total: 0 });

    const result = await service.listCompanies('user-1', {} as ListCompaniesQueryDto);

    expect(repository.findPageForUser).toHaveBeenCalledWith('user-1', {
      skip: 0,
      take: 20,
    });
    expect(result.meta).toEqual({ page: 1, limit: 20, total: 0, totalPages: 0 });
  });

  it('caps the requested page size', async () => {
    repository.findPageForUser.mockResolvedValue({ items: [], total: 0 });

    const result = await service.listCompanies('user-1', {
      page: 1,
      limit: 1000,
    } as ListCompaniesQueryDto);

    expect(repository.findPageForUser).toHaveBeenCalledWith('user-1', {
      skip: 0,
      take: 100,
    });
    expect(result.meta.limit).toBe(100);
  });

  it('updates an existing company', async () => {
    const existing = { id: 'company-1', type: 'store' } as unknown as Company;
    const updated = { id: 'company-1', name: 'New name' } as unknown as Company;
    repository.findByIdForUser.mockResolvedValue(existing);
    repository.updateForUser.mockResolvedValue(updated);

    const result = await service.updateCompany('user-1', 'company-1', {
      name: 'New name',
    } as UpdateCompanyDto);

    expect(result).toBe(updated);
    expect(repository.updateForUser).toHaveBeenCalledWith('user-1', 'company-1', {
      name: 'New name',
    });
  });

  it('returns the existing company when update has no fields', async () => {
    const existing = { id: 'company-1', type: 'store' } as unknown as Company;
    repository.findByIdForUser.mockResolvedValue(existing);

    const result = await service.updateCompany('user-1', 'company-1', {} as UpdateCompanyDto);

    expect(result).toBe(existing);
    expect(repository.updateForUser).not.toHaveBeenCalled();
  });

  it('throws 404 before updating a company outside the tenant', async () => {
    repository.findByIdForUser.mockResolvedValue(null);

    try {
      await service.updateCompany('user-2', 'company-1', { name: 'X' } as UpdateCompanyDto);
      throw new Error('expected rejection');
    } catch (caught) {
      expect(caught).toBeInstanceOf(NotFoundException);
    }
    expect(repository.updateForUser).not.toHaveBeenCalled();
  });

  it('rejects clearing STIR for a dealer company', async () => {
    const existing = { id: 'company-1', type: 'dealer' } as unknown as Company;
    repository.findByIdForUser.mockResolvedValue(existing);

    await expect(
      service.updateCompany('user-1', 'company-1', { stir: '' } as UpdateCompanyDto),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(repository.updateForUser).not.toHaveBeenCalled();
  });

  describe('company logo URL policy (ODR-ADMIN-13)', () => {
    const policy = { allowedHosts: ['cdn.example.test'], isProduction: false };

    function policyService(override = policy): CompaniesService {
      return new CompaniesService(
        repository as unknown as CompaniesRepository,
        undefined,
        override,
      );
    }

    it('accepts and normalizes an approved logo on creation', async () => {
      const created = { id: 'company-1', logoUrl: 'https://cdn.example.test/logo.png' } as unknown as Company;
      repository.create.mockResolvedValue(created);

      await policyService().createCompany('user-1', {
        type: 'store',
        name: 'Store Co',
        logoUrl: 'https://CDN.Example.Test/logo.png',
      } as CreateCompanyDto);

      const [data] = repository.create.mock.calls[0] as [Prisma.CompanyUncheckedCreateInput];
      expect(data.logoUrl).toBe('https://cdn.example.test/logo.png');
    });

    it('allows creation without a logo and with explicit null under empty allowlist', async () => {
      repository.create.mockResolvedValue({ id: 'company-1', logoUrl: null } as unknown as Company);

      await service.createCompany('user-1', {
        type: 'store',
        name: 'Store Co',
      } as CreateCompanyDto);
      await service.createCompany('user-1', {
        type: 'store',
        name: 'Store Co',
        logoUrl: null,
      } as CreateCompanyDto);

      expect(repository.create).toHaveBeenCalledTimes(2);
      for (const call of repository.create.mock.calls) {
        const [data] = call as [Prisma.CompanyUncheckedCreateInput];
        expect(data.logoUrl).toBeNull();
      }
    });

    it.each([
      'https://unknown.example.test/logo.png',
      'https://sub.cdn.example.test/logo.png',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      'file:///etc/passwd',
      'blob:https://cdn.example.test/abc',
      '//cdn.example.test/logo.png',
      'https://user:pass@cdn.example.test/logo.png',
      'https://cdn.example.test:8443/logo.png',
      'not a url',
      '',
    ])('rejects unsafe or unapproved new logo %s with 400 VALIDATION_FAILED', async (logoUrl) => {
      await expect(
        policyService().createCompany('user-1', {
          type: 'store',
          name: 'Store Co',
          logoUrl,
        } as CreateCompanyDto),
      ).rejects.toMatchObject({ response: { code: 'VALIDATION_FAILED' } });
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('rejects http logo URLs in production', async () => {
      const production = policyService({ allowedHosts: ['cdn.example.test'], isProduction: true });
      await expect(
        production.createCompany('user-1', {
          type: 'store',
          name: 'Store Co',
          logoUrl: 'http://cdn.example.test/logo.png',
        } as CreateCompanyDto),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('rejects new unapproved logos when no hosts are configured', async () => {
      await expect(
        service.createCompany('user-1', {
          type: 'store',
          name: 'Store Co',
          logoUrl: 'https://cdn.example.test/logo.png',
        } as CreateCompanyDto),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('rejects an invalid logo update before any write (no partial update)', async () => {
      repository.findByIdForUser.mockResolvedValue(
        { id: 'company-1', type: 'store', logoUrl: null } as unknown as Company,
      );

      await expect(
        policyService().updateCompany('user-1', 'company-1', {
          name: 'Changed',
          logoUrl: 'https://unknown.example.test/logo.png',
        } as UpdateCompanyDto),
      ).rejects.toMatchObject({ response: { code: 'VALIDATION_FAILED' } });

      expect(repository.updateForUser).not.toHaveBeenCalled();
    });

    it('omitted logo preserves semantics and allows unrelated updates beside an invalid stored logo', async () => {
      const existing = {
        id: 'company-1',
        type: 'store',
        logoUrl: 'javascript:alert(1)',
      } as unknown as Company;
      const updated = {
        id: 'company-1',
        type: 'store',
        name: 'New name',
        logoUrl: 'javascript:alert(1)',
      } as unknown as Company;
      repository.findByIdForUser.mockResolvedValue(existing);
      repository.updateForUser.mockResolvedValue(updated);

      const result = await policyService().updateCompany('user-1', 'company-1', {
        name: 'New name',
      } as UpdateCompanyDto);

      expect(repository.updateForUser).toHaveBeenCalledWith('user-1', 'company-1', {
        name: 'New name',
      });
      expect(result.name).toBe('New name');
      expect(result.logoUrl).toBeNull();
    });

    it('explicit null clears the stored logo', async () => {
      repository.findByIdForUser.mockResolvedValue(
        { id: 'company-1', type: 'store', logoUrl: 'https://cdn.example.test/logo.png' } as unknown as Company,
      );
      repository.updateForUser.mockResolvedValue(
        { id: 'company-1', type: 'store', logoUrl: null } as unknown as Company,
      );

      const result = await policyService().updateCompany('user-1', 'company-1', {
        logoUrl: null,
      } as UpdateCompanyDto);

      expect(repository.updateForUser).toHaveBeenCalledWith('user-1', 'company-1', { logoUrl: null });
      expect(result.logoUrl).toBeNull();
    });

    it('sanitizes invalid stored logos on get and list responses', async () => {
      const invalid = { id: 'c1', logoUrl: 'https://unknown.example.test/logo.png' } as unknown as Company;
      const valid = { id: 'c2', logoUrl: 'https://cdn.example.test/logo.png' } as unknown as Company;
      repository.findByIdForUser.mockResolvedValue(invalid);
      repository.findPageForUser.mockResolvedValue({ items: [invalid, valid], total: 2 });

      const single = await policyService().getCompany('user-1', 'c1');
      expect(single.logoUrl).toBeNull();

      const page = await policyService().listCompanies('user-1', {} as ListCompaniesQueryDto);
      expect(page.data.map((item) => item.logoUrl)).toEqual([
        null,
        'https://cdn.example.test/logo.png',
      ]);
    });
  });

  it('maps P2025 from update to 404', async () => {
    const existing = { id: 'company-1', type: 'store' } as unknown as Company;
    repository.findByIdForUser.mockResolvedValue(existing);
    const error = new Prisma.PrismaClientKnownRequestError('missing', {
      code: 'P2025',
      clientVersion: '7.10.1',
    });
    repository.updateForUser.mockRejectedValue(error);

    try {
      await service.updateCompany('user-1', 'company-1', { name: 'X' } as UpdateCompanyDto);
      throw new Error('expected rejection');
    } catch (caught) {
      expect(caught).toBeInstanceOf(NotFoundException);
    }
  });
});
