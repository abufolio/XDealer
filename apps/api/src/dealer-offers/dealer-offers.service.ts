import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { AuditActorType } from '../generated/prisma/enums.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Company, DealerOffer, Product } from '../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { canonicalUuid } from '../common/uuid.js';
import { DealerOffersRepository } from './dealer-offers.repository.js';
import type { CreateOfferDto } from './dto/create-offer.dto.js';
import type { UpdateOfferDto } from './dto/update-offer.dto.js';
import type { ListOffersQueryDto } from './dto/list-offers-query.dto.js';
import type {
  OfferDetailEnvelope,
  OfferFreshness,
  OfferListEnvelope,
  OfferView,
} from './dealer-offers.types.js';
import { toIsoDate, toIsoDateTime } from './dealer-offers.types.js';

const MAX_OFFER_PRICE = new Prisma.Decimal('999999999999.99');
const FRESH_DAYS = 3;
const UPDATE_RECOMMENDED_DAYS = 7;
const STALE_DAYS = 14;

function mapPersistenceError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      const target = error.meta?.target;
      const isOfferDuplicate =
        (Array.isArray(target) && target.includes('company_id') && target.includes('product_id')) ||
        (typeof target === 'string' &&
          (target.includes('company_product_active') ||
            (target.includes('company_id') && target.includes('product_id'))));
      if (isOfferDuplicate) {
        throw new ConflictException({ code: 'OFFER_DUPLICATE' });
      }
    }
    if (error.code === 'P2025') {
      throw new NotFoundException();
    }
    if (error.code === 'P2003') {
      throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    }
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    throw new ServiceUnavailableException();
  }
  throw error;
}

function requireUuid(value: unknown): string {
  const canonical = canonicalUuid(value);
  if (canonical === null) {
    throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  }
  return canonical;
}

function parsePrice(value: string): Prisma.Decimal {
  if (typeof value !== 'string' || !/^\d+(\.\d{1,2})?$/.test(value)) {
    throw new BadRequestException({ code: 'OFFER_PRICE_INVALID' });
  }
  let decimal: Prisma.Decimal;
  try {
    decimal = new Prisma.Decimal(value);
  } catch {
    throw new BadRequestException({ code: 'OFFER_PRICE_INVALID' });
  }
  if (decimal.lte(0) || decimal.gt(MAX_OFFER_PRICE)) {
    throw new BadRequestException({ code: 'OFFER_PRICE_INVALID' });
  }
  return decimal;
}

function parseDate(value: string | null): Date | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  }
  return date;
}

function parsePackQuantity(sellingUnit: string, value: number | null | undefined): number | null {
  if (sellingUnit === 'piece') {
    if (value !== undefined && value !== null) {
      throw new BadRequestException({ code: 'OFFER_PACK_QUANTITY_REQUIRED' });
    }
    return null;
  }
  if (value === undefined || value === null) {
    throw new BadRequestException({ code: 'OFFER_PACK_QUANTITY_REQUIRED' });
  }
  if (!Number.isInteger(value) || value < 1) {
    throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  }
  return value;
}

function parseMinOrderQty(value: number): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  }
  return value;
}

function freshness(lastConfirmedAt: Date, now: Date): OfferFreshness {
  const days = Math.max(0, Math.floor((now.getTime() - lastConfirmedAt.getTime()) / 86_400_000));
  if (days <= FRESH_DAYS) {
    return 'fresh';
  }
  if (days <= UPDATE_RECOMMENDED_DAYS) {
    return 'update_recommended';
  }
  if (days <= STALE_DAYS) {
    return 'stale';
  }
  return 'excluded';
}

function isExpired(priceValidUntil: Date | null, now: Date): boolean {
  if (priceValidUntil === null) {
    return false;
  }
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return today > priceValidUntil.toISOString().slice(0, 10);
}

function calculateNormalizedPrice(
  price: Prisma.Decimal,
  product: Product,
  sellingUnit: string,
  packQuantity: number | null,
): { value: string; basis: string } {
  const baseQuantity = new Prisma.Decimal(product.baseQuantity.toString());
  const multiplier =
    sellingUnit === 'box' ? new Prisma.Decimal(packQuantity ?? 1) : new Prisma.Decimal(1);
  const totalContent = baseQuantity.mul(multiplier);

  let comparisonQuantity = totalContent;
  let basis = 'per_piece';
  if (product.dimension === 'mass') {
    comparisonQuantity = totalContent.div(1000);
    basis = 'per_kg';
  } else if (product.dimension === 'volume') {
    comparisonQuantity = totalContent.div(1000);
    basis = 'per_liter';
  }

  const normalized = price.div(comparisonQuantity).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);
  return { value: normalized.toFixed(6), basis };
}

@Injectable()
export class DealerOffersService {
  constructor(
    @Inject(DealerOffersRepository) private readonly repository: DealerOffersRepository,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private now(): Date {
    const value = this.clock();
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
      throw new Error('Invalid clock value.');
    }
    return value;
  }

  private assertCompanyManageable(company: Company, forArchive: boolean): void {
    if (company === null || company.deletedAt !== null) {
      throw new NotFoundException();
    }
    if (company.type !== 'dealer') {
      throw new ForbiddenException();
    }
    if (forArchive) {
      return;
    }
    if (company.status !== 'pending' && company.status !== 'verified') {
      throw new ForbiddenException();
    }
  }

  private async assertMembership(companyId: string, actorUserId: string, tx?: any): Promise<void> {
    const membership = await this.repository.findActiveMembership(companyId, actorUserId, tx);
    if (membership === null) {
      throw new ForbiddenException();
    }
  }

  private async loadCompany(companyId: string, tx?: any): Promise<Company> {
    const company = await this.repository.findCompanyById(companyId, tx);
    if (company === null || company.deletedAt !== null) {
      throw new NotFoundException();
    }
    return company;
  }

  private toView(offer: DealerOffer, product: Product): OfferView {
    const normalized = calculateNormalizedPrice(
      new Prisma.Decimal(offer.price.toString()),
      product,
      String(offer.sellingUnit),
      offer.packQuantity,
    );
    return {
      id: offer.id,
      companyId: offer.companyId,
      productId: offer.productId,
      productName: product.nameUz,
      productDimension: String(product.dimension),
      productBaseUnit: String(product.baseUnit),
      productBaseQuantity: product.baseQuantity.toString(),
      price: offer.price.toString(),
      currency: offer.currency,
      sellingUnit: String(offer.sellingUnit),
      packQuantity: offer.packQuantity,
      minOrderQty: offer.minOrderQty,
      availabilityStatus: String(offer.availabilityStatus),
      priceValidUntil: toIsoDate(offer.priceValidUntil),
      lastConfirmedAt: toIsoDateTime(offer.lastConfirmedAt),
      status: String(offer.status),
      freshness: freshness(offer.lastConfirmedAt, this.now()),
      normalizedPrice: normalized.value,
      normalizedPriceBasis: normalized.basis,
      createdAt: toIsoDateTime(offer.createdAt),
      updatedAt: toIsoDateTime(offer.updatedAt),
    };
  }

  async listOffers(
    companyIdRaw: unknown,
    actorUserIdRaw: unknown,
    query: ListOffersQueryDto,
  ): Promise<OfferListEnvelope> {
    const companyId = requireUuid(companyIdRaw);
    const actorUserId = requireUuid(actorUserIdRaw);

    const company = await this.loadCompany(companyId);
    this.assertCompanyManageable(company, true);
    await this.assertMembership(companyId, actorUserId);

    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 100);
    if (page * limit > 10_000) {
      throw new BadRequestException({ code: 'PAGINATION_TOO_DEEP' });
    }

    const result = await this.repository.listOffers(companyId, {
      page,
      limit,
      ...(query.status === undefined ? {} : { status: query.status }),
      ...(query.availabilityStatus === undefined ? {} : { availabilityStatus: query.availabilityStatus }),
      ...(query.productId === undefined ? {} : { productId: query.productId }),
    });

    const items = result.items.map((item) => this.toView(item, item.product));
    return {
      data: items,
      meta: {
        page,
        limit,
        total: result.total,
        totalPages: result.total === 0 ? 0 : Math.ceil(result.total / limit),
      },
    };
  }

  async getOffer(companyIdRaw: unknown, offerIdRaw: unknown, actorUserIdRaw: unknown): Promise<OfferDetailEnvelope> {
    const companyId = requireUuid(companyIdRaw);
    const offerId = requireUuid(offerIdRaw);
    const actorUserId = requireUuid(actorUserIdRaw);

    const company = await this.loadCompany(companyId);
    this.assertCompanyManageable(company, true);
    await this.assertMembership(companyId, actorUserId);

    const offer = await this.repository.findOfferById(offerId);
    if (offer === null || offer.companyId !== companyId) {
      throw new NotFoundException();
    }
    const product = await this.repository.findProductById(offer.productId);
    if (product === null) {
      throw new NotFoundException();
    }
    return { data: this.toView(offer, product) };
  }

  async createOffer(companyIdRaw: unknown, actorUserIdRaw: unknown, dto: CreateOfferDto): Promise<OfferDetailEnvelope> {
    const companyId = requireUuid(companyIdRaw);
    const actorUserId = requireUuid(actorUserIdRaw);

    const price = parsePrice(dto.price);
    const sellingUnit = dto.sellingUnit;
    const packQuantity = parsePackQuantity(sellingUnit, dto.packQuantity);
    const minOrderQty = parseMinOrderQty(dto.minOrderQty);
    const availabilityStatus = dto.availabilityStatus;
    const priceValidUntil = parseDate(dto.priceValidUntil ?? null);
    const productId = requireUuid(dto.productId);

    try {
      return await this.repository.transaction(async (tx) => {
        const company = await this.repository.lockCompany(tx, companyId);
        if (company === null) {
          throw new NotFoundException();
        }
        this.assertCompanyManageable(company, false);
        const membership = await this.repository.lockMembership(tx, companyId, actorUserId);
        if (membership === null || String(membership.status) !== 'active') {
          throw new ForbiddenException();
        }

        const product = await this.repository.findProductById(productId, tx);
        if (product === null || product.status !== 'active') {
          throw new NotFoundException();
        }

        const existing = await this.repository.findActiveOffer(companyId, productId, tx);
        if (existing !== null) {
          throw new ConflictException({ code: 'OFFER_DUPLICATE' });
        }

        const now = this.now();
        const offer = await this.repository.createOffer(tx, {
          id: randomUUID(),
          companyId,
          productId,
          price: price as any,
          currency: 'UZS',
          sellingUnit: sellingUnit as any,
          packQuantity,
          minOrderQty,
          availabilityStatus: availabilityStatus as any,
          priceValidUntil,
          lastConfirmedAt: now,
          status: 'active' as any,
          createdBy: actorUserId,
          updatedBy: actorUserId,
        });

        await this.audit.record(tx, {
          actorUserId,
          actorType: AuditActorType.user,
          action: 'dealer.offer.created',
          entityType: 'DealerOffer',
          entityId: offer.id,
          companyId,
          after: {
            companyId,
            productId,
            price: offer.price.toString(),
            currency: offer.currency,
            sellingUnit: offer.sellingUnit,
            packQuantity: offer.packQuantity,
            minOrderQty: offer.minOrderQty,
            availabilityStatus: offer.availabilityStatus,
            priceValidUntil: toIsoDate(offer.priceValidUntil),
            status: offer.status,
          },
        });

        return { data: this.toView(offer, product) };
      });
    } catch (error) {
      mapPersistenceError(error);
    }
  }

  async updateOffer(
    companyIdRaw: unknown,
    offerIdRaw: unknown,
    actorUserIdRaw: unknown,
    dto: UpdateOfferDto,
  ): Promise<OfferDetailEnvelope> {
    const companyId = requireUuid(companyIdRaw);
    const offerId = requireUuid(offerIdRaw);
    const actorUserId = requireUuid(actorUserIdRaw);

    try {
      return await this.repository.transaction(async (tx) => {
        const company = await this.repository.lockCompany(tx, companyId);
        if (company === null) {
          throw new NotFoundException();
        }
        this.assertCompanyManageable(company, false);
        const membership = await this.repository.lockMembership(tx, companyId, actorUserId);
        if (membership === null || String(membership.status) !== 'active') {
          throw new ForbiddenException();
        }

        const existing = await this.repository.findOfferById(offerId, tx);
        if (existing === null || existing.companyId !== companyId || existing.status !== 'active') {
          throw new NotFoundException();
        }

        const product = await this.repository.findProductById(existing.productId, tx);
        if (product === null || product.status !== 'active') {
          throw new NotFoundException();
        }

        const nextPrice = dto.price === undefined ? existing.price.toString() : parsePrice(dto.price).toString();
        const nextSellingUnit = dto.sellingUnit === undefined ? String(existing.sellingUnit) : dto.sellingUnit;
        let nextPackQuantity: number | null;
        if (dto.packQuantity === undefined) {
          nextPackQuantity = existing.packQuantity;
        } else {
          nextPackQuantity = dto.packQuantity;
        }
        if (nextSellingUnit === 'piece') {
          nextPackQuantity = null;
        } else if (nextPackQuantity === null || nextPackQuantity === undefined) {
          throw new BadRequestException({ code: 'OFFER_PACK_QUANTITY_REQUIRED' });
        }
        parsePackQuantity(nextSellingUnit, nextPackQuantity);

        const nextMinOrderQty =
          dto.minOrderQty === undefined ? existing.minOrderQty : parseMinOrderQty(dto.minOrderQty);
        const nextAvailability =
          dto.availabilityStatus === undefined ? String(existing.availabilityStatus) : dto.availabilityStatus;
        const nextPriceValidUntil =
          dto.priceValidUntil === undefined ? existing.priceValidUntil : parseDate(dto.priceValidUntil);

        const now = this.now();
        const updated = await this.repository.updateOffer(tx, offerId, {
          price: new Prisma.Decimal(nextPrice) as any,
          sellingUnit: nextSellingUnit as any,
          packQuantity: nextPackQuantity,
          minOrderQty: nextMinOrderQty,
          availabilityStatus: nextAvailability as any,
          priceValidUntil: nextPriceValidUntil,
          lastConfirmedAt: now,
          updatedBy: actorUserId,
        });

        await this.audit.record(tx, {
          actorUserId,
          actorType: AuditActorType.user,
          action: 'dealer.offer.updated',
          entityType: 'DealerOffer',
          entityId: offerId,
          companyId,
          before: {
            price: existing.price.toString(),
            sellingUnit: existing.sellingUnit,
            packQuantity: existing.packQuantity,
            minOrderQty: existing.minOrderQty,
            availabilityStatus: existing.availabilityStatus,
            priceValidUntil: toIsoDate(existing.priceValidUntil),
          },
          after: {
            price: updated.price.toString(),
            sellingUnit: updated.sellingUnit,
            packQuantity: updated.packQuantity,
            minOrderQty: updated.minOrderQty,
            availabilityStatus: updated.availabilityStatus,
            priceValidUntil: toIsoDate(updated.priceValidUntil),
          },
        });

        return { data: this.toView(updated, product) };
      });
    } catch (error) {
      mapPersistenceError(error);
    }
  }

  async archiveOffer(companyIdRaw: unknown, offerIdRaw: unknown, actorUserIdRaw: unknown): Promise<OfferDetailEnvelope> {
    const companyId = requireUuid(companyIdRaw);
    const offerId = requireUuid(offerIdRaw);
    const actorUserId = requireUuid(actorUserIdRaw);

    try {
      return await this.repository.transaction(async (tx) => {
        const company = await this.repository.lockCompany(tx, companyId);
        if (company === null || company.deletedAt !== null) {
          throw new NotFoundException();
        }
        if (company.type !== 'dealer') {
          throw new ForbiddenException();
        }
        const membership = await this.repository.lockMembership(tx, companyId, actorUserId);
        if (membership === null || String(membership.status) !== 'active') {
          throw new ForbiddenException();
        }

        const existing = await this.repository.findOfferById(offerId, tx);
        if (existing === null || existing.companyId !== companyId || existing.status !== 'active') {
          throw new NotFoundException();
        }

        const updated = await this.repository.updateOffer(tx, offerId, {
          status: 'archived' as any,
          updatedBy: actorUserId,
        });

        const product = await this.repository.findProductById(existing.productId, tx);
        if (product === null) {
          throw new NotFoundException();
        }

        await this.audit.record(tx, {
          actorUserId,
          actorType: AuditActorType.user,
          action: 'dealer.offer.archived',
          entityType: 'DealerOffer',
          entityId: offerId,
          companyId,
          before: { status: existing.status },
          after: { status: updated.status },
        });

        return { data: this.toView(updated, product) };
      });
    } catch (error) {
      mapPersistenceError(error);
    }
  }

  async confirmOffer(companyIdRaw: unknown, offerIdRaw: unknown, actorUserIdRaw: unknown): Promise<OfferDetailEnvelope> {
    const companyId = requireUuid(companyIdRaw);
    const offerId = requireUuid(offerIdRaw);
    const actorUserId = requireUuid(actorUserIdRaw);

    try {
      return await this.repository.transaction(async (tx) => {
        const company = await this.repository.lockCompany(tx, companyId);
        if (company === null) {
          throw new NotFoundException();
        }
        this.assertCompanyManageable(company, false);
        const membership = await this.repository.lockMembership(tx, companyId, actorUserId);
        if (membership === null || String(membership.status) !== 'active') {
          throw new ForbiddenException();
        }

        const existing = await this.repository.findOfferById(offerId, tx);
        if (existing === null || existing.companyId !== companyId || existing.status !== 'active') {
          throw new NotFoundException();
        }

        const now = this.now();
        const updated = await this.repository.updateOffer(tx, offerId, {
          lastConfirmedAt: now,
          updatedBy: actorUserId,
        });

        const product = await this.repository.findProductById(existing.productId, tx);
        if (product === null) {
          throw new NotFoundException();
        }

        await this.audit.record(tx, {
          actorUserId,
          actorType: AuditActorType.user,
          action: 'dealer.offer.confirmed',
          entityType: 'DealerOffer',
          entityId: offerId,
          companyId,
          before: { lastConfirmedAt: existing.lastConfirmedAt.toISOString() },
          after: { lastConfirmedAt: updated.lastConfirmedAt.toISOString() },
        });

        return { data: this.toView(updated, product) };
      });
    } catch (error) {
      mapPersistenceError(error);
    }
  }
}

