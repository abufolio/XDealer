import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';

import { Prisma } from '../generated/prisma/client.js';
import type { Product } from '../generated/prisma/client.js';
import { buildNormalizedPriceSql } from '../common/pricing/normalized-price.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface StoreProductRow {
  readonly id: string;
  readonly nameUz: string;
  readonly nameRu: string | null;
  readonly brand: string | null;
  readonly category: string | null;
  readonly dimension: string;
  readonly baseUnit: string;
  readonly baseQuantity: string | number | { toString(): string };
  readonly barcode: string | null;
  readonly packagingType: string | null;
  readonly dealerCount: number;
  readonly lowestNormalizedPrice: string | number | { toString(): string };
  readonly mostRecentConfirmation: Date | string;
}

export interface StoreOfferRow {
  readonly id: string;
  readonly dealerCompanyId: string;
  readonly dealerName: string;
  readonly dealerLogoUrl: string | null;
  readonly price: string | number | { toString(): string };
  readonly currency: string;
  readonly sellingUnit: string;
  readonly packQuantity: number | null;
  readonly minOrderQty: number;
  readonly availabilityStatus: string;
  readonly priceValidUntil: Date | string | null;
  readonly lastConfirmedAt: Date | string;
  readonly normalizedPrice: string | number | { toString(): string };
  readonly phoneAvailable: boolean;
  readonly telegramAvailable: boolean;
}

export interface StoreSearchProductsParams {
  readonly userId: string;
  readonly companyId: string;
  readonly now: Date;
  readonly q: string | null;
  readonly brand: string | null;
  readonly category: string | null;
  readonly barcode: string | null;
  readonly sort: 'relevance' | 'name';
  readonly page: number;
  readonly limit: number;
}

export interface StoreProductOffersParams {
  readonly userId: string;
  readonly companyId: string;
  readonly productId: string;
  readonly now: Date;
  readonly sort: 'price_asc' | 'price_desc';
  readonly page: number;
  readonly limit: number;
}

function mapPersistenceError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientInitializationError) {
    throw new ServiceUnavailableException();
  }
  throw error;
}

async function persist<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    mapPersistenceError(error);
  }
}

function escapeLike(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

@Injectable()
export class StoreSearchRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  findActiveProduct(productId: string): Promise<Product | null> {
    return this.prisma.product.findFirst({
      where: { id: productId, status: 'active' },
    });
  }

  private storeContextCte(userId: string, companyId: string): Prisma.Sql {
    return Prisma.sql`
      store_ctx AS (
        SELECT c."id" AS "company_id", c."region_id" AS "region_id"
        FROM "companies" c
        JOIN "company_members" m
          ON m."company_id" = c."id"
         AND m."user_id" = ${userId}::uuid
         AND m."status" = 'active'
        WHERE c."id" = ${companyId}::uuid
          AND c."type" = 'store'
          AND c."deleted_at" IS NULL
          AND c."region_id" IS NOT NULL
      )`;
  }

  private eligibleCte(
    userId: string,
    companyId: string,
    now: Date,
  ): Prisma.Sql {
    const normalizedPrice = buildNormalizedPriceSql({
      price: Prisma.sql`o."price"`,
      baseQuantity: Prisma.sql`p."base_quantity"`,
      dimension: Prisma.sql`p."dimension"::text`,
      sellingUnit: Prisma.sql`o."selling_unit"::text`,
      packQuantity: Prisma.sql`o."pack_quantity"`,
    });

    return Prisma.sql`
      eligible AS (
        SELECT
          o."id" AS "offer_id",
          o."company_id" AS "company_id",
          o."product_id" AS "product_id",
          o."price" AS "price",
          o."currency" AS "currency",
          o."selling_unit"::text AS "selling_unit",
          o."pack_quantity" AS "pack_quantity",
          o."min_order_qty" AS "min_order_qty",
          o."availability_status"::text AS "availability_status",
          o."price_valid_until" AS "price_valid_until",
          o."last_confirmed_at" AS "last_confirmed_at",
          p."name_uz" AS "name_uz",
          p."name_ru" AS "name_ru",
          p."brand" AS "brand",
          p."category" AS "category",
          p."dimension"::text AS "dimension",
          p."base_unit"::text AS "base_unit",
          p."base_quantity" AS "base_quantity",
          p."barcode" AS "barcode",
          p."packaging_type" AS "packaging_type",
          p."created_at" AS "product_created_at",
          p."updated_at" AS "product_updated_at",
          dc."id" AS "dealer_company_id",
          dc."name" AS "dealer_name",
          dc."logo_url" AS "dealer_logo_url",
          (d."phone" IS NOT NULL) AS "phone_available",
          (d."telegram_username" IS NOT NULL) AS "telegram_available",
          ${normalizedPrice} AS "normalized_price"
        FROM "dealer_offers" o
        JOIN "products" p
          ON p."id" = o."product_id"
         AND p."status" = 'active'
        JOIN "companies" dc
          ON dc."id" = o."company_id"
         AND dc."type" = 'dealer'
         AND dc."status" = 'verified'
         AND dc."deleted_at" IS NULL
        JOIN "dealers" d
          ON d."company_id" = dc."id"
        CROSS JOIN store_ctx s
        WHERE o."status" = 'active'
          AND dc."region_id" IS NOT NULL
          AND dc."region_id" = s."region_id"
          AND (
            o."price_valid_until" IS NULL
            OR o."price_valid_until" >= ((${now}::timestamptz) AT TIME ZONE 'Asia/Tashkent')::date
          )
          AND o."last_confirmed_at" > ${now}::timestamptz - INTERVAL '15 days'
      )`;
  }

  private productFilters(params: StoreSearchProductsParams): Prisma.Sql {
    const conditions: Prisma.Sql[] = [];
    if (params.q !== null) {
      const pattern = '%' + escapeLike(params.q) + '%';
      conditions.push(
        Prisma.sql`(e."name_uz" ILIKE ${pattern} ESCAPE '\\' OR e."name_ru" ILIKE ${pattern} ESCAPE '\\')`,
      );
    }
    if (params.brand !== null) {
      const pattern = '%' + escapeLike(params.brand) + '%';
      conditions.push(Prisma.sql`e."brand" ILIKE ${pattern} ESCAPE '\\'`);
    }
    if (params.category !== null) {
      const pattern = '%' + escapeLike(params.category) + '%';
      conditions.push(Prisma.sql`e."category" ILIKE ${pattern} ESCAPE '\\'`);
    }
    if (params.barcode !== null) {
      conditions.push(Prisma.sql`e."barcode" = ${params.barcode}`);
    }
    return conditions.length === 0
      ? Prisma.sql`TRUE`
      : Prisma.join(conditions, ' AND ');
  }

  private productOrderBy(
    sort: 'relevance' | 'name',
    q: string | null,
  ): Prisma.Sql {
    if (sort === 'name') {
      return Prisma.sql`ORDER BY e."name_uz" ASC, e."product_updated_at" DESC, e."product_id" ASC`;
    }
    if (q !== null) {
      const exactCond = Prisma.sql`(
        LOWER(e."name_uz") = LOWER(${q})
        OR LOWER(e."name_ru") = LOWER(${q})
      )`;
      const prefixPattern = escapeLike(q) + '%';
      const prefixCond = Prisma.sql`(
        LOWER(e."name_uz") LIKE LOWER(${prefixPattern}) ESCAPE '\\'
        OR LOWER(e."name_ru") LIKE LOWER(${prefixPattern}) ESCAPE '\\'
      )`;
      const relevanceCase = Prisma.sql`CASE WHEN ${exactCond} THEN 0 WHEN ${prefixCond} THEN 1 ELSE 2 END`;
      return Prisma.sql`ORDER BY ${relevanceCase} ASC, e."product_updated_at" DESC, e."product_id" ASC`;
    }
    return Prisma.sql`ORDER BY e."product_updated_at" DESC, e."product_id" ASC`;
  }

  async searchProducts(
    params: StoreSearchProductsParams,
  ): Promise<{ items: StoreProductRow[]; total: number }> {
    const filters = this.productFilters(params);
    const offset = (params.page - 1) * params.limit;
    const orderBy = this.productOrderBy(params.sort, params.q);
    const ctes = Prisma.sql`WITH ${this.storeContextCte(params.userId, params.companyId)}, ${this.eligibleCte(params.userId, params.companyId, params.now)}`;

    const countSql = Prisma.sql`
      ${ctes}
      SELECT COUNT(DISTINCT e."product_id")::int AS "count"
      FROM eligible e
      WHERE ${filters}
    `;

    const listSql = Prisma.sql`
      ${ctes}
      SELECT
        e."product_id" AS "id",
        e."name_uz" AS "nameUz",
        e."name_ru" AS "nameRu",
        e."brand" AS "brand",
        e."category" AS "category",
        e."dimension" AS "dimension",
        e."base_unit" AS "baseUnit",
        e."base_quantity" AS "baseQuantity",
        e."barcode" AS "barcode",
        e."packaging_type" AS "packagingType",
        COUNT(DISTINCT e."company_id")::int AS "dealerCount",
        MIN(e."normalized_price")::text AS "lowestNormalizedPrice",
        MAX(e."last_confirmed_at") AS "mostRecentConfirmation"
      FROM eligible e
      WHERE ${filters}
      GROUP BY
        e."product_id", e."name_uz", e."name_ru", e."brand", e."category",
        e."dimension", e."base_unit", e."base_quantity", e."barcode",
        e."packaging_type", e."product_updated_at"
      ${orderBy}
      OFFSET ${offset}
      LIMIT ${params.limit}
    `;

    const countRows = await persist(() =>
      this.prisma.$queryRaw<{ count: number }[]>(countSql),
    );
    const rows = await persist(() =>
      this.prisma.$queryRaw<StoreProductRow[]>(listSql),
    );

    return {
      items: rows,
      total: countRows[0]?.count ?? 0,
    };
  }

  async listProductOffers(
    params: StoreProductOffersParams,
  ): Promise<{ items: StoreOfferRow[]; total: number }> {
    const offset = (params.page - 1) * params.limit;
    const direction = params.sort === 'price_desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`;
    const ctes = Prisma.sql`WITH ${this.storeContextCte(params.userId, params.companyId)}, ${this.eligibleCte(params.userId, params.companyId, params.now)}`;

    const countSql = Prisma.sql`
      ${ctes}
      SELECT COUNT(*)::int AS "count"
      FROM eligible e
      WHERE e."product_id" = ${params.productId}::uuid
    `;

    const listSql = Prisma.sql`
      ${ctes}
      SELECT
        e."offer_id" AS "id",
        e."dealer_company_id" AS "dealerCompanyId",
        e."dealer_name" AS "dealerName",
        e."dealer_logo_url" AS "dealerLogoUrl",
        e."price" AS "price",
        e."currency" AS "currency",
        e."selling_unit" AS "sellingUnit",
        e."pack_quantity" AS "packQuantity",
        e."min_order_qty" AS "minOrderQty",
        e."availability_status" AS "availabilityStatus",
        e."price_valid_until" AS "priceValidUntil",
        e."last_confirmed_at" AS "lastConfirmedAt",
        e."normalized_price"::text AS "normalizedPrice",
        e."phone_available" AS "phoneAvailable",
        e."telegram_available" AS "telegramAvailable"
      FROM eligible e
      WHERE e."product_id" = ${params.productId}::uuid
      ORDER BY e."normalized_price" ${direction}, e."offer_id" ASC
      OFFSET ${offset}
      LIMIT ${params.limit}
    `;

    const countRows = await persist(() =>
      this.prisma.$queryRaw<{ count: number }[]>(countSql),
    );
    const rows = await persist(() =>
      this.prisma.$queryRaw<StoreOfferRow[]>(listSql),
    );

    return {
      items: rows,
      total: countRows[0]?.count ?? 0,
    };
  }
}
