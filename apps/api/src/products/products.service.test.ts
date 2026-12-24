import { describe, expect, it, vi, beforeEach } from 'vitest';

import { NotFoundException } from '@nestjs/common';
import { BadRequestException } from '@nestjs/common';

import { ProductDimension, ProductBaseUnit, ProductStatus } from '../generated/prisma/enums.js';
import { Prisma, type Product } from '../generated/prisma/client.js';
import type { AuditService } from '../audit/audit.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { ProductsService } from './products.service.js';
import type { ListProductsQueryDto } from './dto/list-products-query.dto.js';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    nameUz: 'Coca-Cola 1.5 L',
    nameRu: null,
    brand: 'Coca-Cola',
    category: 'Beverages',
    dimension: ProductDimension.volume,
    baseUnit: ProductBaseUnit.milliliter,
    baseQuantity: new Prisma.Decimal('1500.000'),
    barcode: '123',
    packagingType: 'PET',
    description: 'desc',
    status: ProductStatus.active,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    ...overrides,
  };
}

function productToRow(product: Product) {
  return {
    id: product.id,
    nameUz: product.nameUz,
    nameRu: product.nameRu,
    brand: product.brand,
    category: product.category,
    dimension: String(product.dimension),
    baseUnit: String(product.baseUnit),
    baseQuantity: product.baseQuantity.toFixed(3),
    barcode: product.barcode,
    packagingType: product.packagingType,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

function makePrisma() {
  const tx = {
    product: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  };
  return {
    product: {
      findMany: vi.fn(),
      count: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
    __tx: tx,
  };
}

function sqlOf(call: unknown[]): string {
  const arg = call[0] as { strings?: string[] } | undefined;
  if (arg && Array.isArray(arg.strings)) {
    return arg.strings.join('?');
  }
  if (Array.isArray(call[0])) {
    return (call[0] as string[]).join('?');
  }
  return String(call[0]);
}

function valuesOf(call: unknown[]): unknown[] {
  const arg = call[0] as { values?: unknown[] } | undefined;
  if (arg && Array.isArray(arg.values)) {
    return arg.values;
  }
  return call.slice(1);
}

describe('ProductsService', () => {
  let prisma: ReturnType<typeof makePrisma>;
  let audit: { record: ReturnType<typeof vi.fn> };
  let service: ProductsService;

  beforeEach(() => {
    prisma = makePrisma();
    audit = { record: vi.fn().mockResolvedValue({}) };
    service = new ProductsService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
  });

  function mockList(products: Product[], count?: number) {
    prisma.$queryRaw
      .mockResolvedValueOnce([{ count: count ?? products.length }])
      .mockResolvedValueOnce(products.map(productToRow));
  }

  it('lists active products with default pagination', async () => {
    const product = makeProduct();
    mockList([product], 1);

    const result = await service.listProducts({} as ListProductsQueryDto);

    expect(prisma.$queryRaw).toHaveBeenCalled();
    const firstSql = sqlOf(prisma.$queryRaw.mock.calls[0]!);
    expect(firstSql).toContain('FROM "products"');
    expect(firstSql).toContain('"status" = \'active\'');
    expect(result.meta).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
    expect(result.data[0]!.baseQuantity).toBe('1500.000');
  });

  it('excludes archived products', async () => {
    mockList([], 0);

    await service.listProducts({} as ListProductsQueryDto);

    const firstSql = sqlOf(prisma.$queryRaw.mock.calls[0]!);
    expect(firstSql).toContain('"status" = \'active\'');
  });

  it('rejects page*limit over the depth limit', async () => {
    await expect(
      service.listProducts({ page: 101, limit: 100 } as ListProductsQueryDto),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('caps limit at maximum page size', async () => {
    mockList([], 0);

    const result = await service.listProducts({ limit: 500 } as ListProductsQueryDto);

    expect(result.meta.limit).toBe(100);
  });

  it('returns product detail', async () => {
    const product = makeProduct();
    (prisma.product.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(product);

    const result = await service.getProduct(product.id);

    expect(result.data.id).toBe(product.id);
    expect(result.data.description).toBe('desc');
  });

  it('throws 404 for missing product', async () => {
    (prisma.product.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);

    await expect(service.getProduct('11111111-1111-4111-8111-111111111111')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('throws 404 for archived product', async () => {
    const product = makeProduct({ status: ProductStatus.archived });
    (prisma.product.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(product);

    await expect(service.getProduct(product.id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('searches q over name_uz and name_ru only', async () => {
    mockList([], 0);

    await service.listProducts({ q: 'Coke' } as ListProductsQueryDto);

    const listCall = prisma.$queryRaw.mock.calls[1]!;
    const sql = sqlOf(listCall);
    expect(sql).toContain('ILIKE');
    const values = valuesOf(listCall);
    // contains pattern bound param
    expect(values).toContain('%Coke%');
  });

  it('applies brand and category filters independently', async () => {
    mockList([], 0);

    await service.listProducts({ brand: 'Coca', category: 'Beverages' } as ListProductsQueryDto);

    const listCall = prisma.$queryRaw.mock.calls[1]!;
    const sql = sqlOf(listCall);
    expect(sql).toContain('"brand" ILIKE');
    expect(sql).toContain('"category" ILIKE');
    const values = valuesOf(listCall);
    expect(values).toContain('%Coca%');
    expect(values).toContain('%Beverages%');
  });

  it('matches barcode exactly', async () => {
    mockList([], 0);

    await service.listProducts({ barcode: '123' } as ListProductsQueryDto);

    const listCall = prisma.$queryRaw.mock.calls[1]!;
    const sql = sqlOf(listCall);
    expect(sql).toContain('"barcode" =');
    const values = valuesOf(listCall);
    expect(values).toContain('123');
  });

  it('orders q results by relevance then updated_at then id', async () => {
    const exact = makeProduct({
      id: '11111111-1111-4111-8111-111111111111',
      nameUz: 'Coke',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    const prefix = makeProduct({
      id: '22222222-2222-4222-8222-222222222222',
      nameUz: 'Coke Zero',
      updatedAt: new Date('2026-01-03T00:00:00.000Z'),
    });
    const contains = makeProduct({
      id: '33333333-3333-4333-8333-333333333333',
      nameUz: 'Cherry Coke',
      updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    });
    // Mock returns already-ordered rows (DB does ordering); service maps them.
    mockList([exact, prefix, contains], 3);

    const result = await service.listProducts({ q: 'Coke' } as ListProductsQueryDto);

    expect(result.data.map((item) => item.id)).toEqual([exact.id, prefix.id, contains.id]);
    const listCall = prisma.$queryRaw.mock.calls[1]!;
    const sql = sqlOf(listCall);
    expect(sql).toContain('CASE WHEN');
    expect(sql).toContain('ORDER BY');
  });

  it('uses updated_at and id as stable tie-breakers', async () => {
    const older = makeProduct({
      id: '11111111-1111-4111-8111-111111111111',
      nameUz: 'Same',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    const newer = makeProduct({
      id: '22222222-2222-4222-8222-222222222222',
      nameUz: 'Same',
      updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    });
    mockList([newer, older], 2);

    const result = await service.listProducts({} as ListProductsQueryDto);

    expect(result.data.map((item) => item.id)).toEqual([newer.id, older.id]);
    const listCall = prisma.$queryRaw.mock.calls[1]!;
    const sql = sqlOf(listCall);
    expect(sql).toContain('"updated_at" DESC');
    expect(sql).toContain('"id" ASC');
  });

  it('applies explicit name sort override', async () => {
    mockList([], 0);
    await service.listProducts({ sort: 'name' } as ListProductsQueryDto);
    const listCall = prisma.$queryRaw.mock.calls[1]!;
    const sql = sqlOf(listCall);
    expect(sql).toContain('"name_uz" ASC');
    expect(sql).toContain('"updated_at" DESC');
    expect(sql).toContain('"id" ASC');
  });

  it('handles literal % _ and backslash in q', async () => {
    mockList([], 0);
    await service.listProducts({ q: '100%_\\' } as ListProductsQueryDto);
    const listCall = prisma.$queryRaw.mock.calls[1]!;
    const values = valuesOf(listCall);
    // contains pattern should escape wildcards
    const containsPattern = values.find((v) => typeof v === 'string' && String(v).includes('100'));
    expect(String(containsPattern)).toBe('%100\\%\\_\\\\%');
  });

  it('preserves decimal output', async () => {
    const product = makeProduct({ baseQuantity: new Prisma.Decimal('1234.567') });
    mockList([product], 1);
    const result = await service.listProducts({} as ListProductsQueryDto);
    expect(result.data[0]!.baseQuantity).toBe('1234.567');
  });

  it('paginates with offset and limit in SQL', async () => {
    mockList([], 0);
    await service.listProducts({ page: 2, limit: 5 } as ListProductsQueryDto);
    const listCall = prisma.$queryRaw.mock.calls[1]!;
    const sql = sqlOf(listCall);
    expect(sql).toContain('OFFSET');
    expect(sql).toContain('LIMIT');
    const values = valuesOf(listCall);
    expect(values).toContain(5); // limit
    expect(values).toContain(5); // offset (page2*5? (2-1)*5=5)
  });

  it('creates a product with valid domain state and audits', async () => {
    const created = makeProduct({ nameUz: 'New Product', baseQuantity: new Prisma.Decimal('1'), dimension: ProductDimension.count, baseUnit: ProductBaseUnit.piece });
    prisma.__tx.product.create.mockResolvedValue(created);
    (prisma.product.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);

    const result = await service.createProduct(
      {
        nameUz: 'New Product',
        dimension: ProductDimension.count,
        baseUnit: ProductBaseUnit.piece,
        baseQuantity: '1',
      },
      '11111111-1111-4111-8111-111111111111',
    );

    expect(prisma.$transaction).toHaveBeenCalled();
    expect(prisma.__tx.product.create).toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'catalog.product.created', entityType: 'Product' }),
    );
    expect(result.data.nameUz).toBe('New Product');
  });

  it('rejects invalid dimension/base_unit combination on create', async () => {
    await expect(
      service.createProduct(
        { nameUz: 'X', dimension: ProductDimension.count, baseUnit: ProductBaseUnit.gram, baseQuantity: '1' },
        '11111111-1111-4111-8111-111111111111',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid count base_quantity on create', async () => {
    await expect(
      service.createProduct(
        { nameUz: 'X', dimension: ProductDimension.count, baseUnit: ProductBaseUnit.piece, baseQuantity: '2' },
        '11111111-1111-4111-8111-111111111111',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('updates only provided fields and preserves omitted', async () => {
    const existing = makeProduct({ nameUz: 'Old', brand: 'B' });
    const updated = makeProduct({ nameUz: 'New', brand: 'B' });
    (prisma.product.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(existing);
    prisma.__tx.product.update.mockResolvedValue(updated);

    const result = await service.updateProduct(
      existing.id,
      { nameUz: 'New' },
      '11111111-1111-4111-8111-111111111111',
    );

    expect(prisma.__tx.product.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { nameUz: 'New' } }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'catalog.product.updated' }),
    );
    expect(result.data.nameUz).toBe('New');
  });

  it('handles explicit null on update', async () => {
    const existing = makeProduct({ nameRu: 'RU', brand: 'B' });
    const updated = makeProduct({ nameRu: null, brand: 'B' });
    (prisma.product.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(existing);
    prisma.__tx.product.update.mockResolvedValue(updated);

    await service.updateProduct(
      existing.id,
      { nameRu: null },
      '11111111-1111-4111-8111-111111111111',
    );

    expect(prisma.__tx.product.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { nameRu: null } }),
    );
  });

  it('validates complete state on partial update', async () => {
    const existing = makeProduct({ dimension: ProductDimension.count, baseUnit: ProductBaseUnit.piece, baseQuantity: new Prisma.Decimal('1') });
    (prisma.product.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(existing);

    await expect(
      service.updateProduct(
        existing.id,
        { baseUnit: ProductBaseUnit.gram },
        '11111111-1111-4111-8111-111111111111',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('archives active product and audits', async () => {
    const existing = makeProduct();
    const archived = makeProduct({ status: ProductStatus.archived });
    (prisma.product.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(existing);
    prisma.__tx.product.update.mockResolvedValue(archived);

    await service.archiveProduct(existing.id, '11111111-1111-4111-8111-111111111111');

    expect(prisma.__tx.product.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'archived' } }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'catalog.product.archived' }),
    );
  });

  it('returns 404 archiving non-active product', async () => {
    const archived = makeProduct({ status: ProductStatus.archived });
    (prisma.product.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(archived);

    await expect(
      service.archiveProduct(archived.id, '11111111-1111-4111-8111-111111111111'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rolls back create when audit fails', async () => {
    const created = makeProduct();
    prisma.__tx.product.create.mockResolvedValue(created);
    prisma.__tx.product.update.mockResolvedValue(created);
    audit.record.mockRejectedValueOnce(new Error('audit fail'));

    await expect(
      service.createProduct(
        { nameUz: 'X', dimension: ProductDimension.count, baseUnit: ProductBaseUnit.piece, baseQuantity: '1' },
        '11111111-1111-4111-8111-111111111111',
      ),
    ).rejects.toBeTruthy();
  });

  it('preserves decimal on create response', async () => {
    const created = makeProduct({ baseQuantity: new Prisma.Decimal('1234.567') });
    prisma.__tx.product.create.mockResolvedValue(created);

    const result = await service.createProduct(
      { nameUz: 'X', dimension: ProductDimension.mass, baseUnit: ProductBaseUnit.gram, baseQuantity: '1234.567' },
      '11111111-1111-4111-8111-111111111111',
    );
    expect(result.data.baseQuantity).toBe('1234.567');
  });
});
