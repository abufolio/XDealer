import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthorizationProvider } from '../common/authorization.js';
import { CompanyStatus } from '../generated/prisma/enums.js';
import type { AdminRepository } from './admin.repository.js';
import { AdminCompaniesReadService } from './admin-companies-read.service.js';
import type {
  DealerCompanyDetailRow,
  DealerCompanySummaryRow,
} from './dto/dealer-company-read.dto.js';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const COMPANY = '44444444-4444-4444-8444-444444444444';
const REGION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NOW = new Date('2026-12-31T12:00:00.000Z');
const UPDATED = new Date('2026-12-31T13:00:00.000Z');

function summaryRow(overrides: Record<string, unknown> = {}) {
  return {
    id: COMPANY,
    name: 'Dealer Co',
    type: 'dealer',
    status: CompanyStatus.pending,
    regionId: REGION,
    logoUrl: 'https://cdn.example.test/logo.png',
    createdAt: NOW,
    updatedAt: UPDATED,
    // Synthetic unexpected/sensitive properties from a bad projection.
    stir: 'marker-stir-secret',
    phone: '+998901112233',
    primaryUserId: 'marker-primary-user-secret',
    verifiedBy: 'marker-verified-by-secret',
    deletedAt: null,
    suspendedReason: 'marker-suspension-secret',
    internalNotes: 'marker-internal-note-secret',
    description: 'marker-description-secret',
    districtId: 'marker-district-secret',
    ...overrides,
  } as unknown as DealerCompanySummaryRow;
}

function detailRow(overrides: Record<string, unknown> = {}) {
  return {
    ...summaryRow(),
    stir: '901000001',
    dealer: { phone: '+998901112233' },
    delegatedResponsiblePerson: 'marker-responsible-secret',
    legalAddress: 'marker-legal-address-secret',
    ...overrides,
  } as unknown as DealerCompanyDetailRow;
}

describe('AdminCompaniesReadService', () => {
  let repository: {
    findDealerCompanies: ReturnType<typeof vi.fn>;
    findDealerCompanyById: ReturnType<typeof vi.fn>;
  };
  let authorization: { authorize: ReturnType<typeof vi.fn> };
  let service: AdminCompaniesReadService;

  beforeEach(() => {
    repository = {
      findDealerCompanies: vi.fn(async () => ({ items: [summaryRow()], total: 1 })),
      findDealerCompanyById: vi.fn(async () => detailRow()),
    };
    authorization = { authorize: vi.fn(async () => ({ allowed: true })) };
    service = new AdminCompaniesReadService(
      repository as unknown as AdminRepository,
      authorization as unknown as AuthorizationProvider,
      { allowedHosts: ['cdn.example.test'], isProduction: false },
    );
  });

  it('checks platform dealer:read before querying the repository', async () => {
    await service.listDealerCompanies(ACTOR, {});

    expect(authorization.authorize).toHaveBeenCalledWith({
      actorUserId: ACTOR,
      permission: 'dealer:read',
      companyId: null,
    });
  });

  it('denies list and detail before any query when authorization fails', async () => {
    authorization.authorize.mockResolvedValue({ allowed: false });

    await expect(service.listDealerCompanies(ACTOR, {})).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.getDealerCompany(ACTOR, COMPANY)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(repository.findDealerCompanies).not.toHaveBeenCalled();
    expect(repository.findDealerCompanyById).not.toHaveBeenCalled();
  });

  it('fails closed when no authorization provider is configured', async () => {
    const noProvider = new AdminCompaniesReadService(
      repository as unknown as AdminRepository,
      undefined,
    );

    await expect(noProvider.listDealerCompanies(ACTOR, {})).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(repository.findDealerCompanies).not.toHaveBeenCalled();
  });

  it('uses documented defaults and deterministic default sort', async () => {
    await service.listDealerCompanies(ACTOR, {});

    expect(repository.findDealerCompanies).toHaveBeenCalledWith({
      skip: 0,
      take: 20,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    });
  });

  it('normalizes search, canonicalizes region and forwards allowlisted filters', async () => {
    await service.listDealerCompanies(ACTOR, {
      page: 2,
      limit: 50,
      q: '   Example    Dealer   ',
      status: CompanyStatus.verified,
      regionId: REGION.toUpperCase(),
      sortBy: 'name',
      sortOrder: 'asc',
    });

    expect(repository.findDealerCompanies).toHaveBeenCalledWith({
      skip: 50,
      take: 50,
      q: 'Example Dealer',
      status: CompanyStatus.verified,
      regionId: REGION,
      sortBy: 'name',
      sortOrder: 'asc',
    });
  });

  it('returns empty data with accurate pagination metadata', async () => {
    repository.findDealerCompanies.mockResolvedValue({ items: [], total: 0 });

    const result = await service.listDealerCompanies(ACTOR, { page: 3, limit: 20 });

    expect(result).toEqual({
      data: [],
      meta: { page: 3, limit: 20, total: 0, totalPages: 0 },
    });
  });

  it('computes totalPages from the same eligible total', async () => {
    repository.findDealerCompanies.mockResolvedValue({ items: [summaryRow()], total: 45 });

    const result = await service.listDealerCompanies(ACTOR, { page: 2, limit: 20 });

    expect(result.meta).toEqual({ page: 2, limit: 20, total: 45, totalPages: 3 });
  });

  it('caps offset depth at 10,000 and rejects deeper pages with PAGINATION_TOO_DEEP', async () => {
    await service.listDealerCompanies(ACTOR, { page: 100, limit: 100 });
    expect(repository.findDealerCompanies).toHaveBeenLastCalledWith({
      skip: 9_900,
      take: 100,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    });

    for (const query of [
      { page: 101, limit: 100 },
      { page: 10_001, limit: 1 },
      { page: 1_000_001, limit: 20 },
    ]) {
      await expect(
        service.listDealerCompanies(ACTOR, query),
      ).rejects.toMatchObject({ response: { code: 'PAGINATION_TOO_DEEP' } });
    }
    expect(repository.findDealerCompanies).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['page zero', { page: 0 }],
    ['unsafe page', { page: Number.MAX_SAFE_INTEGER + 1 }],
    ['fractional page', { page: 1.5 }],
    ['limit zero', { limit: 0 }],
    ['limit above max', { limit: 101 }],
    ['non-numeric page', { page: 'one' }],
    ['invalid status', { status: 'bogus' }],
    ['invalid region', { regionId: 'not-a-uuid' }],
    ['invalid sort field', { sortBy: 'phone' }],
    ['invalid sort order', { sortOrder: 'sideways' }],
    ['blank search', { q: '   ' }],
    ['too long search', { q: 'a'.repeat(101) }],
    ['unknown query key', { internal: 'value' }],
  ])('rejects invalid direct query input: %s', async (_name, query) => {
    await expect(
      service.listDealerCompanies(ACTOR, query as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.findDealerCompanies).not.toHaveBeenCalled();
  });

  it('returns only allowlisted list fields and drops unexpected properties', async () => {
    const result = await service.listDealerCompanies(ACTOR, {});
    const item = result.data[0] as unknown as Record<string, unknown>;

    expect(Object.keys(item).sort()).toEqual([
      'createdAt',
      'id',
      'logoUrl',
      'name',
      'regionId',
      'status',
      'type',
      'updatedAt',
    ]);
    expect(item).toEqual({
      id: COMPANY,
      name: 'Dealer Co',
      type: 'dealer',
      status: CompanyStatus.pending,
      regionId: REGION,
      logoUrl: 'https://cdn.example.test/logo.png',
      createdAt: NOW.toISOString(),
      updatedAt: UPDATED.toISOString(),
    });
    const text = JSON.stringify(result);
    for (const secret of [
      'marker-',
      '901000001',
      '+998',
      'primaryUserId',
      'verifiedBy',
      'suspendedReason',
      'internalNotes',
      'deletedAt',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('returns allowlisted detail fields with masked phone and STIR only', async () => {
    const result = await service.getDealerCompany(ACTOR, COMPANY);
    const data = result.data as unknown as Record<string, unknown>;

    expect(Object.keys(data).sort()).toEqual([
      'createdAt',
      'id',
      'logoUrl',
      'maskedPhone',
      'maskedStir',
      'name',
      'regionId',
      'status',
      'type',
      'updatedAt',
    ]);
    expect(data['maskedPhone']).toBe('+**********33');
    expect(data['maskedStir']).toBe('*******01');
    const text = JSON.stringify(result);
    for (const secret of [
      'marker-',
      '901000001',
      '+998901112233',
      'responsiblePerson',
      'legalAddress',
      'description',
      'suspendedReason',
      'primaryUserId',
      'verifiedBy',
      'deletedAt',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('preserves null masking behavior for missing dealer phone or STIR', async () => {
    repository.findDealerCompanyById.mockResolvedValue(
      detailRow({ stir: null, dealer: null }),
    );

    const result = await service.getDealerCompany(ACTOR, COMPANY);

    expect(result.data.maskedPhone).toBeNull();
    expect(result.data.maskedStir).toBeNull();
  });

  it('returns generic 404 for missing detail and does not query after denial', async () => {
    repository.findDealerCompanyById.mockResolvedValue(null);

    await expect(service.getDealerCompany(ACTOR, COMPANY)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('returns generic 404 for an invalid company id at the service boundary', async () => {
    await expect(service.getDealerCompany(ACTOR, 'not-a-uuid')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(repository.findDealerCompanyById).not.toHaveBeenCalled();
  });

  it('never maps a non-dealer row returned unexpectedly', async () => {
    repository.findDealerCompanyById.mockResolvedValue(
      detailRow({ type: 'store', name: 'marker-store-secret' }),
    );

    await expect(service.getDealerCompany(ACTOR, COMPANY)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('returns approved logos normally and unsafe stored logos as null in list and detail', async () => {
    repository.findDealerCompanies.mockResolvedValue({
      items: [
        summaryRow({ logoUrl: 'https://cdn.example.test/logo.png' }),
        summaryRow({ logoUrl: 'javascript:alert(1)' }),
        summaryRow({ logoUrl: 'https://unknown.example.test/logo.png' }),
        summaryRow({ logoUrl: null }),
      ],
      total: 4,
    });
    repository.findDealerCompanyById.mockResolvedValue(
      detailRow({ logoUrl: 'https://unknown.example.test/logo.png' }),
    );

    const list = await service.listDealerCompanies(ACTOR, {});
    expect(list.data.map((item) => item.logoUrl)).toEqual([
      'https://cdn.example.test/logo.png',
      null,
      null,
      null,
    ]);
    expect(JSON.stringify(list)).not.toContain('javascript:');
    expect(JSON.stringify(list)).not.toContain('unknown.example.test');

    const detail = await service.getDealerCompany(ACTOR, COMPANY);
    expect(detail.data.logoUrl).toBeNull();
    expect(JSON.stringify(detail)).not.toContain('unknown.example.test');
  });

  it('rejects a malformed actor through the same fail-closed provider', async () => {
    authorization.authorize.mockImplementation(
      async (request: { actorUserId: string }) =>
        request.actorUserId === ACTOR ? { allowed: true } : { allowed: false },
    );

    await expect(service.listDealerCompanies('not-a-uuid', {})).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(repository.findDealerCompanies).not.toHaveBeenCalled();
  });
});
