import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { Company, DealerOffer, Product } from '../generated/prisma/client.js';
import { AvailabilityStatus, CompanyStatus, CompanyType, MemberStatus, ProductBaseUnit, ProductDimension, ProductStatus, SellingUnit } from '../generated/prisma/enums.js';

import { DealerOffersRepository } from './dealer-offers.repository.js';
import { DealerOffersService } from './dealer-offers.service.js';
import type { CreateOfferDto } from './dto/create-offer.dto.js';
import { isOfferPubliclyEligible } from './dealer-offers.types.js';

function makeRepository(): any {
  return {
    findCompanyById: vi.fn(),
    lockCompany: vi.fn(),
    lockMembership: vi.fn(),
    findActiveMembership: vi.fn(),
    findProductById: vi.fn(),
    findOfferById: vi.fn(),
    findActiveOffer: vi.fn(),
    listOffers: vi.fn(),
    createOffer: vi.fn(),
    updateOffer: vi.fn(),
    transaction: vi.fn(async (operation: (tx: unknown) => Promise<unknown>) => operation(undefined)),
  };
}

const COMPANY_ID = '11111111-1111-4111-8111-111111111111';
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
  let repository: any;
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

  it('tests public eligibility boundaries', () => {
    const offer = {
      status: 'active',
      priceValidUntil: new Date('2026-12-22T00:00:00.000Z'),
      lastConfirmedAt: new Date('2026-12-20T10:00:00.000Z'),
    } as unknown as any;
    const prod = { status: ProductStatus.active } as unknown as Product;
    const comp = { type: CompanyType.dealer, status: CompanyStatus.verified, deletedAt: null, regionId: 'region-1', dealer: { id: 'dealer-1' } } as unknown as Company;
    expect(isOfferPubliclyEligible(offer, prod, comp, 'region-1', new Date('2026-12-21T20:00:00.000Z'))).toBe(true);
    expect(isOfferPubliclyEligible(offer, prod, comp, 'region-1', new Date('2026-12-22T20:00:00.000Z'))).toBe(false);
    expect(isOfferPubliclyEligible({ ...offer, lastConfirmedAt: new Date('2026-12-01T10:00:00.000Z') } as any, prod, comp, 'region-1', new Date('2026-12-21T10:00:00.000Z'))).toBe(false);
  });

  it('requires dealer type and profile for public eligibility', () => {
    const offer = {
      status: 'active',
      priceValidUntil: null,
      lastConfirmedAt: new Date('2026-12-20T10:00:00.000Z'),
    } as unknown as any;
    const prod = { status: ProductStatus.active } as unknown as Product;
    const dealerComp = { type: CompanyType.dealer, status: CompanyStatus.verified, deletedAt: null, regionId: 'region-1', dealer: { id: 'dealer-1' } } as unknown as Company;
    const storeComp = { type: CompanyType.store, status: CompanyStatus.verified, deletedAt: null, regionId: 'region-1', dealer: { id: 'dealer-1' } } as unknown as Company;
    const noProfileComp = { type: CompanyType.dealer, status: CompanyStatus.verified, deletedAt: null, regionId: 'region-1' } as unknown as Company;
    expect(isOfferPubliclyEligible(offer, prod, dealerComp, 'region-1', new Date('2026-12-21T10:00:00.000Z'))).toBe(true);
    expect(isOfferPubliclyEligible(offer, prod, storeComp, 'region-1', new Date('2026-12-21T10:00:00.000Z'))).toBe(false);
    expect(isOfferPubliclyEligible(offer, prod, noProfileComp, 'region-1', new Date('2026-12-21T10:00:00.000Z'))).toBe(false);
  });
});
