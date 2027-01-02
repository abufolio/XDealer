import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';

import { StoreSearchService } from './store-search.service.js';
import type { StoreContextResolver } from './store-context.resolver.js';
import type { StoreSearchRepository } from './store-search.repository.js';

const NOW = new Date('2026-12-21T10:00:00.000Z');
const USER_ID = '11111111-1111-4111-8111-111111111111';
const COMPANY_ID = '22222222-2222-4222-8222-222222222222';
const PRODUCT_ID = '33333333-3333-4333-8333-333333333333';
const REGION_ID = '44444444-4444-4444-8444-444444444444';

function productRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PRODUCT_ID,
    nameUz: 'Coke',
    nameRu: null,
    brand: 'Coca-Cola',
    category: 'Beverages',
    dimension: 'volume',
    baseUnit: 'milliliter',
    baseQuantity: '1500.000',
    barcode: null,
    packagingType: null,
    dealerCount: 2,
    lowestNormalizedPrice: '13333.333333',
    mostRecentConfirmation: new Date('2026-12-21T09:00:00.000Z'),
    ...overrides,
  };
}

function offerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: '55555555-5555-4555-8555-555555555555',
    dealerCompanyId: '66666666-6666-4666-8666-666666666666',
    dealerName: 'Dealer A',
    dealerLogoUrl: null,
    price: '240000.00',
    currency: 'UZS',
    sellingUnit: 'box',
    packQuantity: 12,
    minOrderQty: 3,
    availabilityStatus: 'out_of_stock',
    priceValidUntil: new Date('2026-12-31T00:00:00.000Z'),
    lastConfirmedAt: new Date('2026-12-12T10:00:00.000Z'),
    normalizedPrice: '13333.333333',
    phoneAvailable: true,
    telegramAvailable: false,
    ...overrides,
  };
}

function activeProduct(overrides: Record<string, unknown> = {}) {
  return {
    id: PRODUCT_ID,
    nameUz: 'Coke',
    nameRu: null,
    brand: 'Coca-Cola',
    category: 'Beverages',
    dimension: 'volume',
    baseUnit: 'milliliter',
    baseQuantity: { toString: () => '1500' },
    barcode: null,
    packagingType: null,
    status: 'active',
    ...overrides,
  };
}

describe('StoreSearchService unit', () => {
  let resolver: { resolve: ReturnType<typeof vi.fn> };
  let repository: {
    searchProducts: ReturnType<typeof vi.fn>;
    listProductOffers: ReturnType<typeof vi.fn>;
    findActiveProduct: ReturnType<typeof vi.fn>;
  };
  let service: StoreSearchService;

  beforeEach(() => {
    resolver = {
      resolve: vi.fn().mockResolvedValue({ companyId: COMPANY_ID, regionId: REGION_ID }),
    };
    repository = {
      searchProducts: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      listProductOffers: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      findActiveProduct: vi.fn().mockResolvedValue(activeProduct()),
    };
    service = new StoreSearchService(
      resolver as unknown as StoreContextResolver,
      repository as unknown as StoreSearchRepository,
      () => NOW,
      { allowedHosts: ['cdn.example.test'], isProduction: false },
    );
  });

  it('resolves store context and maps product search rows', async () => {
    repository.searchProducts.mockResolvedValue({
      items: [productRow()],
      total: 1,
    });

    const result = await service.searchProducts(COMPANY_ID, USER_ID, {
      q: '  coke ',
      brand: ' Coca ',
      page: 1,
      limit: 20,
    });

    expect(resolver.resolve).toHaveBeenCalledWith(USER_ID, COMPANY_ID);
    expect(repository.searchProducts).toHaveBeenCalledWith({
      userId: USER_ID,
      companyId: COMPANY_ID,
      now: NOW,
      q: 'coke',
      brand: 'Coca',
      category: null,
      barcode: null,
      sort: 'relevance',
      page: 1,
      limit: 20,
    });
    expect(result.meta).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
    expect(result.data[0]).toMatchObject({
      id: PRODUCT_ID,
      name: 'Coke',
      dealerCount: 2,
      comparisonBasis: 'per_liter',
      lowestNormalizedPrice: {
        amount: '13333.333333',
        currency: 'UZS',
        basis: 'per_liter',
      },
      mostRecentOfferConfirmation: '2026-12-21T09:00:00.000Z',
    });
  });

  it('maps dimension-specific comparison basis and decimal serialization', async () => {
    repository.searchProducts.mockResolvedValue({
      items: [
        productRow({ id: 'a', dimension: 'mass', baseUnit: 'gram', lowestNormalizedPrice: '16000' }),
        productRow({ id: 'b', dimension: 'count', baseUnit: 'piece', lowestNormalizedPrice: '10.5' }),
      ],
      total: 2,
    });

    const result = await service.searchProducts(COMPANY_ID, USER_ID, {});

    expect(result.data[0]!.comparisonBasis).toBe('per_kg');
    expect(result.data[0]!.lowestNormalizedPrice.amount).toBe('16000.000000');
    expect(result.data[1]!.comparisonBasis).toBe('per_piece');
    expect(result.data[1]!.lowestNormalizedPrice.amount).toBe('10.500000');
  });

  it('uses existing pagination defaults, caps limit, and rejects deep pages', async () => {
    await service.searchProducts(COMPANY_ID, USER_ID, {});
    expect(repository.searchProducts).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, limit: 20 }),
    );

    await service.searchProducts(COMPANY_ID, USER_ID, { limit: 1000 });
    expect(repository.searchProducts).toHaveBeenLastCalledWith(
      expect.objectContaining({ limit: 100 }),
    );

    await expect(
      service.searchProducts(COMPANY_ID, USER_ID, { page: 501, limit: 20 }),
    ).rejects.toMatchObject({ response: { code: 'PAGINATION_TOO_DEEP' } });
  });

  it('rejects invalid filters and sort values', async () => {
    await expect(
      service.searchProducts(COMPANY_ID, USER_ID, { page: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.searchProducts(COMPANY_ID, USER_ID, { sort: 'price_asc' as never }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.searchProducts(COMPANY_ID, 'bad-user', {}),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns 404 when the product is missing or archived', async () => {
    repository.findActiveProduct.mockResolvedValue(null);

    await expect(
      service.listProductOffers(COMPANY_ID, PRODUCT_ID, USER_ID, {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.listProductOffers).not.toHaveBeenCalled();
  });

  it('maps comparable offers with freshness, availability, channels, and no raw contacts', async () => {
    repository.listProductOffers.mockResolvedValue({
      items: [
        offerRow(),
        offerRow({
          id: '77777777-7777-4777-8777-777777777777',
          price: '21000',
          sellingUnit: 'piece',
          packQuantity: null,
          availabilityStatus: 'in_stock',
          lastConfirmedAt: new Date('2026-12-21T09:00:00.000Z'),
          normalizedPrice: '14000',
          phoneAvailable: false,
          telegramAvailable: true,
        }),
      ],
      total: 2,
    });

    const result = await service.listProductOffers(COMPANY_ID, PRODUCT_ID, USER_ID, {});

    expect(resolver.resolve).toHaveBeenCalledWith(USER_ID, COMPANY_ID);
    expect(repository.listProductOffers).toHaveBeenCalledWith({
      userId: USER_ID,
      companyId: COMPANY_ID,
      productId: PRODUCT_ID,
      now: NOW,
      sort: 'price_asc',
      page: 1,
      limit: 20,
    });
    expect(result.data.product).toMatchObject({
      id: PRODUCT_ID,
      name: 'Coke',
      dimension: 'volume',
      baseQuantity: '1500',
    });
    expect(result.data.comparisonBasis).toBe('per_liter');
    expect(result.meta).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });

    const first = result.data.offers[0]!;
    expect(first.price).toEqual({
      amount: '240000.00',
      currency: 'UZS',
      sellingUnit: 'box',
      packQuantity: 12,
    });
    expect(first.normalizedPrice).toEqual({
      amount: '13333.333333',
      currency: 'UZS',
      basis: 'per_liter',
    });
    expect(first.availabilityStatus).toBe('out_of_stock');
    expect(first.freshness).toBe('stale');
    expect(first.priceValidUntil).toBe('2026-12-31');
    expect(first.lastConfirmedAt).toBe('2026-12-12T10:00:00.000Z');
    expect(first.contactChannels).toEqual({ phone: true, telegram: false });

    const second = result.data.offers[1]!;
    expect(second.price.amount).toBe('21000.00');
    expect(second.normalizedPrice.amount).toBe('14000.000000');
    expect(second.availabilityStatus).toBe('in_stock');
    expect(second.freshness).toBe('fresh');
    expect(second.contactChannels).toEqual({ phone: false, telegram: true });

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('http');
    expect(Object.keys(first.dealer).sort()).toEqual(['companyId', 'logoUrl', 'name']);
  });

  it('serializes only approved Store Search dealer logo URLs and hides unsafe stored values', async () => {
    repository.listProductOffers.mockResolvedValue({
      items: [
        offerRow({ id: 'o-1', dealerLogoUrl: 'https://cdn.example.test/logo.png' }),
        offerRow({ id: 'o-2', dealerLogoUrl: 'javascript:alert(1)' }),
        offerRow({ id: 'o-3', dealerLogoUrl: 'https://unknown.example.test/logo.png' }),
        offerRow({ id: 'o-4', dealerLogoUrl: null }),
      ],
      total: 4,
    });

    const result = await service.listProductOffers(COMPANY_ID, PRODUCT_ID, USER_ID, {});

    expect(result.data.offers.map((offer) => offer.dealer.logoUrl)).toEqual([
      'https://cdn.example.test/logo.png',
      null,
      null,
      null,
    ]);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('javascript:');
    expect(serialized).not.toContain('unknown.example.test');
  });

  it('supports price_desc sorting for offers', async () => {
    await service.listProductOffers(COMPANY_ID, PRODUCT_ID, USER_ID, {
      sort: 'price_desc',
      page: 2,
      limit: 5,
    });

    expect(repository.listProductOffers).toHaveBeenCalledWith(
      expect.objectContaining({ sort: 'price_desc', page: 2, limit: 5 }),
    );
  });
});
