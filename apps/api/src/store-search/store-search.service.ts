import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';

import { Prisma } from '../generated/prisma/client.js';
import type { Product } from '../generated/prisma/client.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { canonicalUuid } from '../common/uuid.js';
import {
  COMPANY_LOGO_POLICY,
  EMPTY_COMPANY_LOGO_POLICY,
  sanitizeCompanyLogoUrl,
  type CompanyLogoPolicy,
} from '../common/company-logo-url.js';
import {
  comparisonBasisForDimension,
  freshnessFor,
} from '../common/pricing/normalized-price.js';
import { StoreContextResolver } from './store-context.resolver.js';
import {
  StoreSearchRepository,
  type StoreOfferRow,
  type StoreProductRow,
} from './store-search.repository.js';
import {
  DEFAULT_STORE_OFFER_LIMIT,
  MAX_STORE_OFFER_LIMIT,
  MAX_STORE_OFFER_PAGE_DEPTH,
} from './dto/product-offers-query.dto.js';
import {
  DEFAULT_STORE_SEARCH_LIMIT,
  MAX_STORE_SEARCH_LIMIT,
  MAX_STORE_SEARCH_PAGE_DEPTH,
} from './dto/search-products-query.dto.js';
import type { SearchProductsQueryDto } from './dto/search-products-query.dto.js';
import type { ProductOffersQueryDto } from './dto/product-offers-query.dto.js';
import type {
  StoreOfferComparisonView,
  StoreProductOffersEnvelope,
  StoreProductPublicView,
  StoreSearchProductListEnvelope,
  StoreSearchProductView,
} from './store-search.types.js';

function requireUuid(value: unknown): string {
  const canonical = canonicalUuid(value);
  if (canonical === null) {
    throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  }
  return canonical;
}

function trimmedOrNull(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function toDateOnly(value: Date | string | null): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return typeof value === 'string' ? value.slice(0, 10) : value.toISOString().slice(0, 10);
}

function toIsoDateTime(value: Date | string): string {
  return toDate(value).toISOString();
}

function formatAmount(
  value: string | number | { toString(): string },
  decimals: 2 | 6,
): string {
  return new Prisma.Decimal(String(value)).toFixed(decimals);
}

function resolvePagination(
  pageRaw: number | undefined,
  limitRaw: number | undefined,
  defaults: { defaultLimit: number; maxLimit: number; maxDepth: number },
): { page: number; limit: number } {
  const page = pageRaw ?? 1;
  const limit = Math.min(limitRaw ?? defaults.defaultLimit, defaults.maxLimit);
  if (!Number.isInteger(page) || page < 1) {
    throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  }
  if (!Number.isInteger(limit) || limit < 1) {
    throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  }
  if (page * limit > defaults.maxDepth) {
    throw new BadRequestException({ code: 'PAGINATION_TOO_DEEP' });
  }
  return { page, limit };
}

function toProductPublicView(product: Product): StoreProductPublicView {
  return {
    id: product.id,
    name: product.nameUz,
    nameUz: product.nameUz,
    nameRu: product.nameRu,
    brand: product.brand,
    category: product.category,
    dimension: String(product.dimension),
    baseUnit: String(product.baseUnit),
    baseQuantity: product.baseQuantity.toString(),
    barcode: product.barcode,
    packagingType: product.packagingType,
  };
}

@Injectable()
export class StoreSearchService {
  constructor(
    @Inject(StoreContextResolver) private readonly contextResolver: StoreContextResolver,
    @Inject(StoreSearchRepository) private readonly repository: StoreSearchRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    @Optional()
    @Inject(COMPANY_LOGO_POLICY)
    private readonly logoPolicy?: CompanyLogoPolicy,
  ) {}

  private now(): Date {
    const value = this.clock();
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
      throw new Error('Invalid clock value.');
    }
    return value;
  }

  private toProductView(row: StoreProductRow): StoreSearchProductView {
    const dimension = String(row.dimension);
    const basis = comparisonBasisForDimension(dimension);
    return {
      id: row.id,
      name: row.nameUz,
      nameUz: row.nameUz,
      nameRu: row.nameRu,
      brand: row.brand,
      category: row.category,
      dimension,
      baseUnit: String(row.baseUnit),
      baseQuantity: String(row.baseQuantity),
      barcode: row.barcode,
      packagingType: row.packagingType,
      dealerCount: Number(row.dealerCount),
      comparisonBasis: basis,
      lowestNormalizedPrice: {
        amount: formatAmount(row.lowestNormalizedPrice, 6),
        currency: 'UZS',
        basis,
      },
      mostRecentOfferConfirmation: toIsoDateTime(row.mostRecentConfirmation),
    };
  }

  private toOfferView(
    row: StoreOfferRow,
    now: Date,
    comparisonBasis: string,
  ): StoreOfferComparisonView {
    return {
      id: row.id,
      dealer: {
        companyId: row.dealerCompanyId,
        name: row.dealerName,
        logoUrl: sanitizeCompanyLogoUrl(
          row.dealerLogoUrl,
          this.logoPolicy ?? EMPTY_COMPANY_LOGO_POLICY,
        ),
      },
      price: {
        amount: formatAmount(row.price, 2),
        currency: row.currency,
        sellingUnit: String(row.sellingUnit),
        packQuantity: row.packQuantity,
      },
      normalizedPrice: {
        amount: formatAmount(row.normalizedPrice, 6),
        currency: 'UZS',
        basis: comparisonBasis,
      },
      minOrderQty: Number(row.minOrderQty),
      availabilityStatus: String(row.availabilityStatus),
      freshness: freshnessFor(toDate(row.lastConfirmedAt), now),
      lastConfirmedAt: toIsoDateTime(row.lastConfirmedAt),
      priceValidUntil: toDateOnly(row.priceValidUntil),
      contactChannels: {
        phone: row.phoneAvailable === true,
        telegram: row.telegramAvailable === true,
      },
    };
  }

  async searchProducts(
    companyIdRaw: unknown,
    userIdRaw: unknown,
    query: SearchProductsQueryDto,
  ): Promise<StoreSearchProductListEnvelope> {
    const companyId = requireUuid(companyIdRaw);
    const userId = requireUuid(userIdRaw);
    const context = await this.contextResolver.resolve(userId, companyId);
    const { page, limit } = resolvePagination(query.page, query.limit, {
      defaultLimit: DEFAULT_STORE_SEARCH_LIMIT,
      maxLimit: MAX_STORE_SEARCH_LIMIT,
      maxDepth: MAX_STORE_SEARCH_PAGE_DEPTH,
    });

    const sort = query.sort ?? 'relevance';
    if (sort !== 'relevance' && sort !== 'name') {
      throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    }

    const now = this.now();
    const result = await this.repository.searchProducts({
      userId,
      companyId: context.companyId,
      now,
      q: trimmedOrNull(query.q),
      brand: trimmedOrNull(query.brand),
      category: trimmedOrNull(query.category),
      barcode: trimmedOrNull(query.barcode),
      sort,
      page,
      limit,
    });

    return {
      data: result.items.map((row) => this.toProductView(row)),
      meta: {
        page,
        limit,
        total: result.total,
        totalPages: result.total === 0 ? 0 : Math.ceil(result.total / limit),
      },
    };
  }

  async listProductOffers(
    companyIdRaw: unknown,
    productIdRaw: unknown,
    userIdRaw: unknown,
    query: ProductOffersQueryDto,
  ): Promise<StoreProductOffersEnvelope> {
    const companyId = requireUuid(companyIdRaw);
    const productId = requireUuid(productIdRaw);
    const userId = requireUuid(userIdRaw);
    const context = await this.contextResolver.resolve(userId, companyId);
    const { page, limit } = resolvePagination(query.page, query.limit, {
      defaultLimit: DEFAULT_STORE_OFFER_LIMIT,
      maxLimit: MAX_STORE_OFFER_LIMIT,
      maxDepth: MAX_STORE_OFFER_PAGE_DEPTH,
    });

    const sort = query.sort ?? 'price_asc';
    if (sort !== 'price_asc' && sort !== 'price_desc') {
      throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    }

    const product = await this.repository.findActiveProduct(productId);
    if (product === null) {
      throw new NotFoundException();
    }

    const now = this.now();
    const result = await this.repository.listProductOffers({
      userId,
      companyId: context.companyId,
      productId,
      now,
      sort,
      page,
      limit,
    });

    const comparisonBasis = comparisonBasisForDimension(String(product.dimension));
    const offers = result.items.map((row) =>
      this.toOfferView(row, now, comparisonBasis),
    );

    return {
      data: {
        product: toProductPublicView(product),
        comparisonBasis,
        offers,
      },
      meta: {
        page,
        limit,
        total: result.total,
        totalPages: result.total === 0 ? 0 : Math.ceil(result.total / limit),
      },
    };
  }
}
