import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { Company, DealerOffer, Product } from '../generated/prisma/client.js';
import { AvailabilityStatus, CompanyStatus, CompanyType, MemberStatus, ProductBaseUnit, ProductDimension, ProductStatus, SellingUnit } from '../generated/prisma/enums.js';

import type { DealerOffersRepository } from './dealer-offers.repository.js';
import { DealerOffersService } from './dealer-offers.service.js';
import type { CreateOfferDto } from './dto/create-offer.dto.js';
import { isOfferPubliclyEligible } from './dealer-offers.types.js';

function makeRepository() {
  return {
    findCompanyById: vi.fn(),
    lockCompany: vi.fn(),
    lockMembership: vi.fn(),
    findActiveMembership: vi.fn(),
    findProductById: vi.fn(),
    findOfferById: vi.fn(),
    lockAndFindOffer: vi.fn(),
    findActiveOffer: vi.fn(),
    listOffers: vi.fn(),
    createOffer: vi.fn(),
    updateOffer: vi.fn(),
    transaction: vi.fn(async (operation: (tx: unknown) => Promise<unknown>) => operation(undefined)),
  };
}

const COMPANY_ID = '11111111-1111-4111-8111-111111111111';
const OFFER_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const PRODUCT_ID = '55555555-5555-4555-8555-555555555555';

function company(): Company {
  return {
    id: COMPANY_ID,
    type: CompanyType.dealer,
    status: CompanyStatus.verified,
    deletedAt: null,
  } as unknown as Company;
}

function product(dimension: ProductDimension, baseQuantity: string, baseUnit: ProductBaseUnit): Product {
  return {
    id: PRODUCT_ID,
    nameUz: 'Product',
    dimension,
    baseUnit,
    baseQuantity,
    status: ProductStatus.active,
  } as unknown as Product;
}

describe('DealerOffersService unit', () => {
  let repository: ReturnType<typeof makeRepository>;
  let service: DealerOffersService;
  const audit = { record: vi.fn().mockResolvedValue({}) };

  beforeEach(() => {
    repository = makeRepository();
    audit.record.mockClear();
    audit.record.mockResolvedValue({});
    repository.findCompanyById.mockResolvedValue(company());
    repository.lockCompany.mockResolvedValue(company());
    repository.lockMembership.mockResolvedValue({ status: MemberStatus.active });
    repository.findActiveMembership.mockResolvedValue({ status: MemberStatus.active });
    service = new DealerOffersService(repository as unknown as DealerOffersRepository, audit as never, () => new Date('2026-12-21T10:00:00.000Z'));
  });

  it('rejects invalid price', async () => {
    await expect(
      service.createOffer(COMPANY_ID, USER_ID, {
        productId: PRODUCT_ID,
        price: '0',
        sellingUnit: SellingUnit.piece,
        minOrderQty: 1,
        availabilityStatus: AvailabilityStatus.in_stock,
      } as CreateOfferDto),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('normalizes count piece', async () => {
    const p = product(ProductDimension.count, '1', ProductBaseUnit.piece);
    repository.findProductById.mockResolvedValue(p);
    repository.findActiveOffer.mockResolvedValue(null);
    repository.createOffer.mockResolvedValue({
      id: 'offer-1',
      companyId: COMPANY_ID,
      productId: PRODUCT_ID,
      price: new Prisma.Decimal('10.00'),
      currency: 'UZS',
      sellingUnit: SellingUnit.piece,
      packQuantity: null,
      minOrderQty: 1,
      availabilityStatus: AvailabilityStatus.in_stock,
      priceValidUntil: null,
      lastConfirmedAt: new Date('2026-12-21T10:00:00.000Z'),
      status: 'active',
      createdBy: USER_ID,
      updatedBy: USER_ID,
      createdAt: new Date('2026-12-21T10:00:00.000Z'),
      updatedAt: new Date('2026-12-21T10:00:00.000Z'),
    } as unknown as DealerOffer);

    const result = await service.createOffer(COMPANY_ID, USER_ID, {
      productId: PRODUCT_ID,
      price: '10.00',
      sellingUnit: SellingUnit.piece,
      minOrderQty: 1,
      availabilityStatus: AvailabilityStatus.in_stock,
    } as CreateOfferDto);
    expect(result.data.normalizedPrice).toBe('10.000000');
    expect(result.data.normalizedPriceBasis).toBe('per_piece');
  });

  it('normalizes mass with HALF_UP rounding', async () => {
    const p = product(ProductDimension.mass, '3', ProductBaseUnit.gram);
    repository.findProductById.mockResolvedValue(p);
    repository.findActiveOffer.mockResolvedValue(null);
    repository.createOffer.mockResolvedValue({
      id: 'offer-2',
      companyId: COMPANY_ID,
      productId: PRODUCT_ID,
      price: new Prisma.Decimal('10.00'),
      currency: 'UZS',
      sellingUnit: SellingUnit.piece,
      packQuantity: null,
      minOrderQty: 1,
      availabilityStatus: AvailabilityStatus.in_stock,
      priceValidUntil: null,
      lastConfirmedAt: new Date('2026-12-21T10:00:00.000Z'),
      status: 'active',
      createdBy: USER_ID,
      updatedBy: USER_ID,
      createdAt: new Date('2026-12-21T10:00:00.000Z'),
      updatedAt: new Date('2026-12-21T10:00:00.000Z'),
    } as unknown as DealerOffer);

    const result = await service.createOffer(COMPANY_ID, USER_ID, {
      productId: PRODUCT_ID,
      price: '10.00',
      sellingUnit: SellingUnit.piece,
      minOrderQty: 1,
      availabilityStatus: AvailabilityStatus.in_stock,
    } as CreateOfferDto);
    expect(result.data.normalizedPrice).toBe('3333.333333');
  });

  it('normalizes volume box', async () => {
    const p = product(ProductDimension.volume, '500', ProductBaseUnit.milliliter);
    repository.findProductById.mockResolvedValue(p);
    repository.findActiveOffer.mockResolvedValue(null);
    repository.createOffer.mockResolvedValue({
      id: 'offer-3',
      companyId: COMPANY_ID,
      productId: PRODUCT_ID,
      price: new Prisma.Decimal('12.00'),
      currency: 'UZS',
      sellingUnit: SellingUnit.box,
      packQuantity: 4,
      minOrderQty: 1,
      availabilityStatus: AvailabilityStatus.in_stock,
      priceValidUntil: null,
      lastConfirmedAt: new Date('2026-12-21T10:00:00.000Z'),
      status: 'active',
      createdBy: USER_ID,
      updatedBy: USER_ID,
      createdAt: new Date('2026-12-21T10:00:00.000Z'),
      updatedAt: new Date('2026-12-21T10:00:00.000Z'),
    } as unknown as DealerOffer);

    const result = await service.createOffer(COMPANY_ID, USER_ID, {
      productId: PRODUCT_ID,
      price: '12.00',
      sellingUnit: SellingUnit.box,
      packQuantity: 4,
      minOrderQty: 1,
      availabilityStatus: AvailabilityStatus.in_stock,
    } as CreateOfferDto);
    expect(result.data.normalizedPrice).toBe('6.000000');
    expect(result.data.normalizedPriceBasis).toBe('per_liter');
  });

  it('maps duplicate active offer to OFFER_DUPLICATE', async () => {
    const p = product(ProductDimension.count, '1', ProductBaseUnit.piece);
    repository.findProductById.mockResolvedValue(p);
    repository.findActiveOffer.mockResolvedValue({ id: 'existing' });
    await expect(
      service.createOffer(COMPANY_ID, USER_ID, {
        productId: PRODUCT_ID,
        price: '10.00',
        sellingUnit: SellingUnit.piece,
        minOrderQty: 1,
        availabilityStatus: AvailabilityStatus.in_stock,
      } as CreateOfferDto),
    ).rejects.toMatchObject({ response: { code: 'OFFER_DUPLICATE' } });
  });

  it('returns freshness for detail', async () => {
    const p = product(ProductDimension.count, '1', ProductBaseUnit.piece);
    repository.findOfferById.mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      companyId: COMPANY_ID,
      productId: PRODUCT_ID,
      price: new Prisma.Decimal('10.00'),
      currency: 'UZS',
      sellingUnit: SellingUnit.piece,
      packQuantity: null,
      minOrderQty: 1,
      availabilityStatus: AvailabilityStatus.in_stock,
      priceValidUntil: null,
      lastConfirmedAt: new Date('2026-12-10T10:00:00.000Z'),
      status: 'active',
      createdAt: new Date('2026-12-10T10:00:00.000Z'),
      updatedAt: new Date('2026-12-10T10:00:00.000Z'),
    } as unknown as DealerOffer);
    repository.findProductById.mockResolvedValue(p);

    const result = await service.getOffer(COMPANY_ID, '11111111-1111-4111-8111-111111111111', USER_ID);
    expect(result.data.freshness).toBe('stale');
  });

  it('locks the offer row and rejects an archived edit', async () => {
    repository.lockAndFindOffer.mockResolvedValue({
      id: OFFER_ID,
      companyId: COMPANY_ID,
      productId: PRODUCT_ID,
      status: 'archived',
    });

    await expect(
      service.updateOffer(COMPANY_ID, OFFER_ID, USER_ID, { price: '11.00' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.lockAndFindOffer).toHaveBeenCalledWith(OFFER_ID, undefined);
    expect(repository.findOfferById).not.toHaveBeenCalled();
    expect(repository.updateOffer).not.toHaveBeenCalled();
  });

  it('locks the offer row for archive and confirm', async () => {
    const p = product(ProductDimension.count, '1', ProductBaseUnit.piece);
    const active = {
      id: OFFER_ID,
      companyId: COMPANY_ID,
      productId: PRODUCT_ID,
      price: new Prisma.Decimal('10.00'),
      currency: 'UZS',
      sellingUnit: SellingUnit.piece,
      packQuantity: null,
      minOrderQty: 1,
      availabilityStatus: AvailabilityStatus.in_stock,
      priceValidUntil: null,
      lastConfirmedAt: new Date('2026-12-20T10:00:00.000Z'),
      status: 'active',
      createdAt: new Date('2026-12-20T10:00:00.000Z'),
      updatedAt: new Date('2026-12-20T10:00:00.000Z'),
    } as unknown as DealerOffer;
    repository.findProductById.mockResolvedValue(p);
    repository.lockAndFindOffer.mockResolvedValue(active);
    repository.updateOffer.mockResolvedValue({ ...active, status: 'archived' });

    const archived = await service.archiveOffer(COMPANY_ID, OFFER_ID, USER_ID);
    expect(archived.data.status).toBe('archived');
    expect(repository.lockAndFindOffer).toHaveBeenCalledWith(OFFER_ID, undefined);

    repository.lockAndFindOffer.mockResolvedValue({ ...active, status: 'archived' });
    await expect(
      service.confirmOffer(COMPANY_ID, OFFER_ID, USER_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('public eligibility fail-closed', () => {
    const NOW = new Date('2026-12-21T10:00:00.000Z');
    const offer = {
      status: 'active',
      priceValidUntil: new Date('2026-12-22T00:00:00.000Z'),
      lastConfirmedAt: new Date('2026-12-20T10:00:00.000Z'),
      availabilityStatus: AvailabilityStatus.out_of_stock,
    } as unknown as DealerOffer;
    const prod = { id: PRODUCT_ID, status: ProductStatus.active } as unknown as Product;
    const dealerComp = {
      id: COMPANY_ID,
      type: CompanyType.dealer,
      status: CompanyStatus.verified,
      deletedAt: null,
      regionId: 'region-1',
      dealer: { id: 'dealer-1', companyId: COMPANY_ID },
    } as unknown as Company;

    it('accepts an eligible out-of-stock offer and keeps expiration inclusive in Asia/Tashkent', () => {
      expect(isOfferPubliclyEligible(offer, prod, dealerComp, 'region-1', NOW)).toBe(true);
      expect(
        isOfferPubliclyEligible(offer, prod, dealerComp, 'region-1', new Date('2026-12-21T20:00:00.000Z')),
      ).toBe(true);
      expect(
        isOfferPubliclyEligible(offer, prod, dealerComp, 'region-1', new Date('2026-12-22T20:00:00.000Z')),
      ).toBe(false);
    });

    it('keeps existing freshness boundaries', () => {
      const at = (days: number, ms = 0) =>
        new Date(NOW.getTime() - days * 86_400_000 - ms);
      expect(isOfferPubliclyEligible({ ...offer, lastConfirmedAt: at(3) }, prod, dealerComp, 'region-1', NOW)).toBe(true);
      expect(isOfferPubliclyEligible({ ...offer, lastConfirmedAt: at(4) }, prod, dealerComp, 'region-1', NOW)).toBe(true);
      expect(isOfferPubliclyEligible({ ...offer, lastConfirmedAt: at(7) }, prod, dealerComp, 'region-1', NOW)).toBe(true);
      expect(isOfferPubliclyEligible({ ...offer, lastConfirmedAt: at(8) }, prod, dealerComp, 'region-1', NOW)).toBe(true);
      expect(isOfferPubliclyEligible({ ...offer, lastConfirmedAt: at(14) }, prod, dealerComp, 'region-1', NOW)).toBe(true);
      expect(isOfferPubliclyEligible({ ...offer, lastConfirmedAt: at(15) }, prod, dealerComp, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible({ ...offer, lastConfirmedAt: at(14, 1) }, prod, dealerComp, 'region-1', NOW)).toBe(true);
    });

    it('rejects missing or null company, product, offer, or store region', () => {
      expect(isOfferPubliclyEligible(offer, prod, null, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, prod, undefined, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, null, dealerComp, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, undefined, dealerComp, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(null, prod, dealerComp, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(undefined, prod, dealerComp, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, prod, dealerComp, null, NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, prod, dealerComp, undefined, NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, prod, dealerComp, '', NOW)).toBe(false);
    });

    it('rejects non-active offer or product', () => {
      expect(isOfferPubliclyEligible({ ...offer, status: 'archived' }, prod, dealerComp, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, { ...prod, status: ProductStatus.archived }, dealerComp, 'region-1', NOW)).toBe(false);
    });

    it('requires dealer type, verified status, and not deleted', () => {
      expect(isOfferPubliclyEligible(offer, prod, { ...dealerComp, type: CompanyType.store }, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, prod, { ...dealerComp, type: CompanyType.distributor }, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, prod, { ...dealerComp, status: CompanyStatus.pending }, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, prod, { ...dealerComp, status: CompanyStatus.suspended }, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, prod, { ...dealerComp, status: CompanyStatus.rejected }, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, prod, { ...dealerComp, status: CompanyStatus.inactive }, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, prod, { ...dealerComp, deletedAt: NOW }, 'region-1', NOW)).toBe(false);
    });

    it('requires a matching dealer profile', () => {
      const withoutDealer = { ...dealerComp } as Company & { dealer?: unknown };
      delete withoutDealer.dealer;
      expect(isOfferPubliclyEligible(offer, prod, withoutDealer, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, prod, dealerComp, 'region-1', NOW, null)).toBe(false);
      expect(isOfferPubliclyEligible(offer, prod, dealerComp, 'region-1', NOW, undefined)).toBe(true);
      expect(
        isOfferPubliclyEligible(offer, prod, dealerComp, 'region-1', NOW, {
          id: 'dealer-1',
          companyId: '99999999-9999-4999-8999-999999999999',
        }),
      ).toBe(false);
      expect(
        isOfferPubliclyEligible(offer, prod, dealerComp, 'region-1', NOW, { id: 'dealer-1' }),
      ).toBe(false);
    });

    it('requires matching non-null company region', () => {
      expect(isOfferPubliclyEligible(offer, prod, { ...dealerComp, regionId: null }, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, prod, { ...dealerComp, regionId: 'region-2' }, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(offer, prod, dealerComp, 'region-2', NOW)).toBe(false);
    });

    it('rejects malformed offer timestamps', () => {
      const malformedOffer = (overrides: Record<string, unknown>): DealerOffer =>
        ({ ...offer, ...overrides }) as unknown as DealerOffer;
      expect(isOfferPubliclyEligible(malformedOffer({ lastConfirmedAt: null }), prod, dealerComp, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(malformedOffer({ lastConfirmedAt: 'bad' }), prod, dealerComp, 'region-1', NOW)).toBe(false);
      expect(isOfferPubliclyEligible(malformedOffer({ priceValidUntil: 'bad' }), prod, dealerComp, 'region-1', NOW)).toBe(false);
    });
  });
});
