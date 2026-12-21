import { BadRequestException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { AuditActorType } from '../generated/prisma/enums.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Product } from '../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  DEFAULT_PRODUCT_LIMIT,
  DEFAULT_PRODUCT_PAGE,
  MAX_PRODUCT_LIMIT,
  MAX_PRODUCT_PAGE_DEPTH,
} from './dto/list-products-query.dto.js';
import type { ListProductsQueryDto } from './dto/list-products-query.dto.js';
import type { CreateProductDto } from './dto/create-product.dto.js';
import type { UpdateProductDto } from './dto/update-product.dto.js';
import type {
  ProductDetailEnvelope,
  ProductListEnvelope,
  ProductView,
} from './products.types.js';

function mapPersistenceError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2025') {
      throw new NotFoundException();
    }
    if (error.code === 'P2002') {
      throw new BadRequestException({ code: 'DUPLICATE_PRODUCT' });
    }
  }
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

function toView(product: Product, includeDescription: boolean): ProductView {
  const base: ProductView = {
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
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
  if (includeDescription) {
    return { ...base, description: product.description };
  }
  return base;
}

interface ProductRow {
  readonly id: string;
  readonly nameUz: string;
  readonly nameRu: string | null;
  readonly brand: string | null;
  readonly category: string | null;
  readonly dimension: string;
  readonly baseUnit: string;
  readonly baseQuantity: string | number;
  readonly barcode: string | null;
  readonly packagingType: string | null;
  readonly createdAt: Date | string;
  readonly updatedAt: Date | string;
}

function toDate(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function rowToView(row: ProductRow): ProductView {
  return {
    id: row.id,
    name: row.nameUz,
    nameUz: row.nameUz,
    nameRu: row.nameRu,
    brand: row.brand,
    category: row.category,
    dimension: String(row.dimension),
    baseUnit: String(row.baseUnit),
    baseQuantity: String(row.baseQuantity),
    barcode: row.barcode,
    packagingType: row.packagingType,
    createdAt: toDate(row.createdAt),
    updatedAt: toDate(row.updatedAt),
  };
}

function escapeLike(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function validateDomainState(
  dimension: string,
  baseUnit: string,
  baseQuantity: string,
): void {
  const compatible =
    (dimension === 'count' && baseUnit === 'piece') ||
    (dimension === 'mass' && baseUnit === 'gram') ||
    (dimension === 'volume' && baseUnit === 'milliliter');
  if (!compatible) {
    throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  }
  let qty: Prisma.Decimal;
  try {
    qty = new Prisma.Decimal(baseQuantity);
  } catch {
    throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  }
  if (qty.lte(0)) {
    throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  }
  if (dimension === 'count' && !qty.equals(1)) {
    throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  }
}

@Injectable()
export class ProductsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async listProducts(query: ListProductsQueryDto): Promise<ProductListEnvelope> {
    const page = query.page ?? DEFAULT_PRODUCT_PAGE;
    const limit = Math.min(query.limit ?? DEFAULT_PRODUCT_LIMIT, MAX_PRODUCT_LIMIT);
    if (page * limit > MAX_PRODUCT_PAGE_DEPTH) {
      throw new BadRequestException({ code: 'PAGINATION_TOO_DEEP' });
    }

    const qTerm =
      query.q && query.q.trim().length > 0 ? query.q.trim() : null;

    const conditions: Prisma.Sql[] = [Prisma.sql`"status" = 'active'`];

    if (qTerm !== null) {
      const containsPattern = '%' + escapeLike(qTerm) + '%';
      conditions.push(
        Prisma.sql`("name_uz" ILIKE ${containsPattern} ESCAPE '\\' OR "name_ru" ILIKE ${containsPattern} ESCAPE '\\')`,
      );
    }
    if (query.brand && query.brand.trim().length > 0) {
      const brandTerm = query.brand.trim();
      const brandPattern = '%' + escapeLike(brandTerm) + '%';
      conditions.push(Prisma.sql`"brand" ILIKE ${brandPattern} ESCAPE '\\'`);
    }
    if (query.category && query.category.trim().length > 0) {
      const categoryTerm = query.category.trim();
      const categoryPattern = '%' + escapeLike(categoryTerm) + '%';
      conditions.push(Prisma.sql`"category" ILIKE ${categoryPattern} ESCAPE '\\'`);
    }
    if (query.barcode && query.barcode.trim().length > 0) {
      const barcodeTerm = query.barcode.trim();
      conditions.push(Prisma.sql`"barcode" = ${barcodeTerm}`);
    }

    const whereSql = Prisma.join(conditions, ' AND ');

    const countSql = Prisma.sql`SELECT COUNT(*)::int AS "count" FROM "products" WHERE ${whereSql}`;
    const countRows = await persist(() =>
      this.prisma.$queryRaw<{ count: number }[]>(countSql),
    );
    const total = countRows[0]?.count ?? 0;

    const offset = (page - 1) * limit;

    let orderBySql: Prisma.Sql;
    if (query.sort === 'name') {
      orderBySql = Prisma.sql`ORDER BY "name_uz" ASC, "updated_at" DESC, "id" ASC`;
    } else if (qTerm !== null) {
      const exactCond = Prisma.sql`(
        LOWER("name_uz") = LOWER(${qTerm})
        OR LOWER("name_ru") = LOWER(${qTerm})
      )`;
      const prefixPattern = escapeLike(qTerm) + '%';
      const prefixCond = Prisma.sql`(
        LOWER("name_uz") LIKE LOWER(${prefixPattern}) ESCAPE '\\'
        OR LOWER("name_ru") LIKE LOWER(${prefixPattern}) ESCAPE '\\'
      )`;
      const relevanceCase = Prisma.sql`CASE WHEN ${exactCond} THEN 0 WHEN ${prefixCond} THEN 1 ELSE 2 END`;
      orderBySql = Prisma.sql`ORDER BY ${relevanceCase} ASC, "updated_at" DESC, "id" ASC`;
    } else {
      orderBySql = Prisma.sql`ORDER BY "updated_at" DESC, "id" ASC`;
    }

    const listSql = Prisma.sql`
      SELECT "id",
             "name_uz" AS "nameUz",
             "name_ru" AS "nameRu",
             "brand",
             "category",
             "dimension"::text AS "dimension",
             "base_unit"::text AS "baseUnit",
             "base_quantity" AS "baseQuantity",
             "barcode",
             "packaging_type" AS "packagingType",
             "created_at" AS "createdAt",
             "updated_at" AS "updatedAt"
      FROM "products"
      WHERE ${whereSql}
      ${orderBySql}
      OFFSET ${offset}
      LIMIT ${limit}
    `;

    const rows = await persist(() =>
      this.prisma.$queryRaw<ProductRow[]>(listSql),
    );

    return {
      data: rows.map((row) => rowToView(row)),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async getProduct(id: string): Promise<ProductDetailEnvelope> {
    const product = await persist(() =>
      this.prisma.product.findUnique({ where: { id } }),
    );
    if (product === null || product.status !== 'active') {
      throw new NotFoundException();
    }
    return { data: toView(product, true) };
  }

  async createProduct(
    dto: CreateProductDto,
    actorUserId: string,
  ): Promise<ProductDetailEnvelope> {
    validateDomainState(dto.dimension, dto.baseUnit, dto.baseQuantity);

    const id = randomUUID();
    return persist(async () => {
      return this.prisma.$transaction(async (tx) => {
        const created = await tx.product.create({
          data: {
            id,
            nameUz: dto.nameUz,
            nameRu: dto.nameRu ?? null,
            brand: dto.brand ?? null,
            category: dto.category ?? null,
            dimension: dto.dimension as any,
            baseUnit: dto.baseUnit as any,
            baseQuantity: new Prisma.Decimal(dto.baseQuantity),
            barcode: dto.barcode ?? null,
            packagingType: dto.packagingType ?? null,
            description: dto.description ?? null,
            status: 'active' as any,
          },
        });
        await this.audit.record(tx, {
          actorUserId,
          actorType: AuditActorType.user,
          action: 'catalog.product.created',
          entityType: 'Product',
          entityId: id,
          after: {
            nameUz: created.nameUz,
            nameRu: created.nameRu,
            brand: created.brand,
            category: created.category,
            dimension: created.dimension,
            baseUnit: created.baseUnit,
            baseQuantity: created.baseQuantity.toString(),
            barcode: created.barcode,
            packagingType: created.packagingType,
            description: created.description,
            status: created.status,
          },
        });
        return { data: toView(created, true) };
      });
    });
  }

  async updateProduct(
    id: string,
    dto: UpdateProductDto,
    actorUserId: string,
  ): Promise<ProductDetailEnvelope> {
    const existing = await persist(() =>
      this.prisma.product.findUnique({ where: { id } }),
    );
    if (existing === null || existing.status !== 'active') {
      throw new NotFoundException();
    }

    const nextDimension = dto.dimension ?? String(existing.dimension);
    const nextBaseUnit = dto.baseUnit ?? String(existing.baseUnit);
    const nextBaseQuantity =
      dto.baseQuantity !== undefined
        ? dto.baseQuantity
        : existing.baseQuantity.toString();

    validateDomainState(nextDimension, nextBaseUnit, nextBaseQuantity);

    const updateData: Prisma.ProductUpdateInput = {};
    if (dto.nameUz !== undefined) updateData.nameUz = dto.nameUz;
    if (dto.nameRu !== undefined) updateData.nameRu = dto.nameRu;
    if (dto.brand !== undefined) updateData.brand = dto.brand;
    if (dto.category !== undefined) updateData.category = dto.category;
    if (dto.dimension !== undefined) updateData.dimension = dto.dimension as any;
    if (dto.baseUnit !== undefined) updateData.baseUnit = dto.baseUnit as any;
    if (dto.baseQuantity !== undefined) {
      updateData.baseQuantity = new Prisma.Decimal(dto.baseQuantity);
    }
    if (dto.barcode !== undefined) updateData.barcode = dto.barcode;
    if (dto.packagingType !== undefined) updateData.packagingType = dto.packagingType;
    if (dto.description !== undefined) updateData.description = dto.description;

    return persist(async () => {
      return this.prisma.$transaction(async (tx) => {
        const updated = await tx.product.update({ where: { id }, data: updateData });
        await this.audit.record(tx, {
          actorUserId,
          actorType: AuditActorType.user,
          action: 'catalog.product.updated',
          entityType: 'Product',
          entityId: id,
          before: {
            nameUz: existing.nameUz,
            nameRu: existing.nameRu,
            brand: existing.brand,
            category: existing.category,
            dimension: existing.dimension,
            baseUnit: existing.baseUnit,
            baseQuantity: existing.baseQuantity.toString(),
            barcode: existing.barcode,
            packagingType: existing.packagingType,
            description: existing.description,
            status: existing.status,
          },
          after: {
            nameUz: updated.nameUz,
            nameRu: updated.nameRu,
            brand: updated.brand,
            category: updated.category,
            dimension: updated.dimension,
            baseUnit: updated.baseUnit,
            baseQuantity: updated.baseQuantity.toString(),
            barcode: updated.barcode,
            packagingType: updated.packagingType,
            description: updated.description,
            status: updated.status,
          },
        });
        return { data: toView(updated, true) };
      });
    });
  }

  async archiveProduct(
    id: string,
    actorUserId: string,
  ): Promise<ProductDetailEnvelope> {
    const existing = await persist(() =>
      this.prisma.product.findUnique({ where: { id } }),
    );
    if (existing === null || existing.status !== 'active') {
      throw new NotFoundException();
    }

    return persist(async () => {
      return this.prisma.$transaction(async (tx) => {
        const updated = await tx.product.update({
          where: { id },
          data: { status: 'archived' as any },
        });
        await this.audit.record(tx, {
          actorUserId,
          actorType: AuditActorType.user,
          action: 'catalog.product.archived',
          entityType: 'Product',
          entityId: id,
          before: { status: existing.status },
          after: { status: updated.status },
        });
        return { data: toView(updated, true) };
      });
    });
  }
}
