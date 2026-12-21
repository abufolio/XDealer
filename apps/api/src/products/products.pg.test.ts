import 'reflect-metadata';

import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';

import { vi } from 'vitest';
import { ProductsService } from './products.service.js';
import { ProductDimension, ProductBaseUnit, ProductStatus } from '../generated/prisma/enums.js';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

function makeClient(): PrismaClient {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 4 });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

describe('products PostgreSQL integration', () => {
  let prisma: PrismaClient;
  let service: ProductsService;

  beforeAll(async () => {
    prisma = makeClient();
    service = new ProductsService(prisma as never, { record: vi.fn().mockResolvedValue({}) } as never);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "products" CASCADE');
  });

  it('orders q results by relevance tier in PostgreSQL', async () => {
    await prisma.product.createMany({
      data: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          nameUz: 'Coke',
          brand: 'Coca-Cola',
          category: 'Beverages',
          dimension: ProductDimension.volume,
          baseUnit: ProductBaseUnit.milliliter,
          baseQuantity: '1.5' as any,
          status: ProductStatus.active,
          updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        },
        {
          id: '22222222-2222-4222-8222-222222222222',
          nameUz: 'Coke Zero',
          brand: 'Coca-Cola',
          category: 'Beverages',
          dimension: ProductDimension.volume,
          baseUnit: ProductBaseUnit.milliliter,
          baseQuantity: '1.5' as any,
          status: ProductStatus.active,
          updatedAt: new Date('2026-01-03T00:00:00.000Z'),
        },
        {
          id: '33333333-3333-4333-8333-333333333333',
          nameUz: 'Cherry Coke',
          brand: 'Coca-Cola',
          category: 'Beverages',
          dimension: ProductDimension.volume,
          baseUnit: ProductBaseUnit.milliliter,
          baseQuantity: '1.5' as any,
          status: ProductStatus.active,
          updatedAt: new Date('2026-01-02T00:00:00.000Z'),
        },
        {
          id: '44444444-4444-4444-8444-444444444444',
          nameUz: 'Coke Archived',
          brand: 'Coca-Cola',
          category: 'Beverages',
          dimension: ProductDimension.volume,
          baseUnit: ProductBaseUnit.milliliter,
          baseQuantity: '1.5' as any,
          status: ProductStatus.archived,
          updatedAt: new Date('2026-01-04T00:00:00.000Z'),
        },
      ],
    });

    const result = await service.listProducts({ q: 'Coke' } as any);
    expect(result.data.map((i) => i.id)).toEqual([
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
    ]);
    expect(result.meta.total).toBe(3);
  });

  it('uses updated_at then id as stable tie-breakers', async () => {
    await prisma.product.createMany({
      data: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          nameUz: 'Same',
          dimension: ProductDimension.count,
          baseUnit: ProductBaseUnit.piece,
          baseQuantity: '1' as any,
          status: ProductStatus.active,
          updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        },
        {
          id: '22222222-2222-4222-8222-222222222222',
          nameUz: 'Same',
          dimension: ProductDimension.count,
          baseUnit: ProductBaseUnit.piece,
          baseQuantity: '1' as any,
          status: ProductStatus.active,
          updatedAt: new Date('2026-01-02T00:00:00.000Z'),
        },
      ],
    });
    const result = await service.listProducts({} as any);
    expect(result.data.map((i) => i.id)).toEqual([
      '22222222-2222-4222-8222-222222222222',
      '11111111-1111-4111-8111-111111111111',
    ]);
  });

  it('id tie-break when updated_at equal', async () => {
    const sameDate = new Date('2026-01-01T00:00:00.000Z');
    await prisma.product.createMany({
      data: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          nameUz: 'Same',
          dimension: ProductDimension.count,
          baseUnit: ProductBaseUnit.piece,
          baseQuantity: '1' as any,
          status: ProductStatus.active,
          updatedAt: sameDate,
        },
        {
          id: '11111111-1111-4111-8111-111111111111',
          nameUz: 'Same',
          dimension: ProductDimension.count,
          baseUnit: ProductBaseUnit.piece,
          baseQuantity: '1' as any,
          status: ProductStatus.active,
          updatedAt: sameDate,
        },
      ],
    });
    const result = await service.listProducts({} as any);
    expect(result.data.map((i) => i.id)).toEqual([
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
    ]);
  });

  it('explicit name sort overrides relevance', async () => {
    await prisma.product.createMany({
      data: [
        { id: '11111111-1111-4111-8111-111111111111', nameUz: 'Zebra', dimension: ProductDimension.count, baseUnit: ProductBaseUnit.piece, baseQuantity: '1' as any, status: ProductStatus.active },
        { id: '22222222-2222-4222-8222-222222222222', nameUz: 'Apple', dimension: ProductDimension.count, baseUnit: ProductBaseUnit.piece, baseQuantity: '1' as any, status: ProductStatus.active },
      ],
    });
    const result = await service.listProducts({ sort: 'name' } as any);
    expect(result.data.map((i) => i.nameUz)).toEqual(['Apple', 'Zebra']);
  });

  it('filters by brand and category independently', async () => {
    await prisma.product.createMany({
      data: [
        { id: '11111111-1111-4111-8111-111111111111', nameUz: 'P1', brand: 'Acme', category: 'Cat1', dimension: ProductDimension.count, baseUnit: ProductBaseUnit.piece, baseQuantity: '1' as any, status: ProductStatus.active },
        { id: '22222222-2222-4222-8222-222222222222', nameUz: 'P2', brand: 'Other', category: 'Cat1', dimension: ProductDimension.count, baseUnit: ProductBaseUnit.piece, baseQuantity: '1' as any, status: ProductStatus.active },
        { id: '33333333-3333-4333-8333-333333333333', nameUz: 'P3', brand: 'Acme', category: 'Cat2', dimension: ProductDimension.count, baseUnit: ProductBaseUnit.piece, baseQuantity: '1' as any, status: ProductStatus.active },
      ],
    });
    const r1 = await service.listProducts({ brand: 'Acme' } as any);
    expect(r1.meta.total).toBe(2);
    const r2 = await service.listProducts({ brand: 'Acme', category: 'Cat1' } as any);
    expect(r2.meta.total).toBe(1);
    expect(r2.data[0]!.id).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('matches barcode exactly', async () => {
    await prisma.product.createMany({
      data: [
        { id: '11111111-1111-4111-8111-111111111111', nameUz: 'P1', barcode: '123', dimension: ProductDimension.count, baseUnit: ProductBaseUnit.piece, baseQuantity: '1' as any, status: ProductStatus.active },
        { id: '22222222-2222-4222-8222-222222222222', nameUz: 'P2', barcode: '1234', dimension: ProductDimension.count, baseUnit: ProductBaseUnit.piece, baseQuantity: '1' as any, status: ProductStatus.active },
      ],
    });
    const result = await service.listProducts({ barcode: '123' } as any);
    expect(result.meta.total).toBe(1);
    expect(result.data[0]!.id).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('excludes archived products', async () => {
    await prisma.product.createMany({
      data: [
        { id: '11111111-1111-4111-8111-111111111111', nameUz: 'Coke', dimension: ProductDimension.count, baseUnit: ProductBaseUnit.piece, baseQuantity: '1' as any, status: ProductStatus.active },
        { id: '22222222-2222-4222-8222-222222222222', nameUz: 'Coke', dimension: ProductDimension.count, baseUnit: ProductBaseUnit.piece, baseQuantity: '1' as any, status: ProductStatus.archived },
      ],
    });
    const result = await service.listProducts({ q: 'Coke' } as any);
    expect(result.meta.total).toBe(1);
  });

  it('paginates with correct boundaries and count', async () => {
    const data = Array.from({ length: 5 }, (_, i) => ({
      id: `${i + 1}1111111-1111-4111-8111-111111111111`.slice(0, 36),
      nameUz: `Product ${String(i).padStart(2, '0')}`,
      dimension: ProductDimension.count,
      baseUnit: ProductBaseUnit.piece,
      baseQuantity: '1' as any,
      status: ProductStatus.active,
      updatedAt: new Date(Date.now() + i * 1000),
    }));
    // ids must be valid uuids; use fixed list instead
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "products" CASCADE');
    const ids = [
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
      '44444444-4444-4444-8444-444444444444',
      '55555555-5555-4555-8555-555555555555',
    ];
    await prisma.product.createMany({
      data: ids.map((id, i) => ({
        id,
        nameUz: `Product ${String(i).padStart(2, '0')}`,
        dimension: ProductDimension.count,
        baseUnit: ProductBaseUnit.piece,
        baseQuantity: '1' as any,
        status: ProductStatus.active,
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      })),
    });

    const p1 = await service.listProducts({ page: 1, limit: 2 } as any);
    expect(p1.data.length).toBe(2);
    expect(p1.meta.total).toBe(5);
    expect(p1.meta.totalPages).toBe(3);

    const p3 = await service.listProducts({ page: 3, limit: 2 } as any);
    expect(p3.data.length).toBe(1);
  });

  it('treats % _ and backslash literally in q', async () => {
    await prisma.product.createMany({
      data: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          nameUz: '100%_\\',
          dimension: ProductDimension.count,
          baseUnit: ProductBaseUnit.piece,
          baseQuantity: '1' as any,
          status: ProductStatus.active,
        },
        {
          id: '22222222-2222-4222-8222-222222222222',
          nameUz: '100X',
          dimension: ProductDimension.count,
          baseUnit: ProductBaseUnit.piece,
          baseQuantity: '1' as any,
          status: ProductStatus.active,
        },
      ],
    });
    const result = await service.listProducts({ q: '100%_\\' } as any);
    expect(result.meta.total).toBe(1);
    expect(result.data[0]!.id).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('preserves decimal serialization', async () => {
    await prisma.product.create({
      data: {
        id: '11111111-1111-4111-8111-111111111111',
        nameUz: 'Dec',
        dimension: ProductDimension.mass,
        baseUnit: ProductBaseUnit.gram,
        baseQuantity: '1234.567' as any,
        status: ProductStatus.active,
      },
    });
    const result = await service.listProducts({} as any);
    expect(result.data[0]!.baseQuantity).toBe('1234.567');
  });

  it('creates a product in PostgreSQL', async () => {
    const result = await service.createProduct(
      {
        nameUz: 'Created',
        dimension: ProductDimension.count,
        baseUnit: ProductBaseUnit.piece,
        baseQuantity: '1',
        brand: 'B',
      } as any,
      '11111111-1111-4111-8111-111111111111',
    );
    expect(result.data.nameUz).toBe('Created');
    const row = await prisma.product.findUnique({ where: { id: result.data.id } });
    expect(row).not.toBeNull();
    expect(row?.status).toBe(ProductStatus.active);
  });

  it('rejects invalid create domain state without inserting', async () => {
    await expect(
      service.createProduct(
        { nameUz: 'X', dimension: ProductDimension.count, baseUnit: ProductBaseUnit.gram, baseQuantity: '1' } as any,
        '11111111-1111-4111-8111-111111111111',
      ),
    ).rejects.toBeTruthy();
    const count = await prisma.product.count();
    expect(count).toBe(0);
  });

  it('partial update preserves omitted fields in PostgreSQL', async () => {
    await prisma.product.create({
      data: {
        id: '11111111-1111-4111-8111-111111111111',
        nameUz: 'Old',
        brand: 'BrandX',
        dimension: ProductDimension.count,
        baseUnit: ProductBaseUnit.piece,
        baseQuantity: '1' as any,
        status: ProductStatus.active,
      },
    });
    const result = await service.updateProduct(
      '11111111-1111-4111-8111-111111111111',
      { nameUz: 'New' } as any,
      '11111111-1111-4111-8111-111111111111',
    );
    expect(result.data.nameUz).toBe('New');
    expect(result.data.brand).toBe('BrandX');
  });

  it('explicit null clears optional field in PostgreSQL', async () => {
    await prisma.product.create({
      data: {
        id: '11111111-1111-4111-8111-111111111111',
        nameUz: 'Old',
        brand: 'BrandX',
        dimension: ProductDimension.count,
        baseUnit: ProductBaseUnit.piece,
        baseQuantity: '1' as any,
        status: ProductStatus.active,
      },
    });
    const result = await service.updateProduct(
      '11111111-1111-4111-8111-111111111111',
      { brand: null } as any,
      '11111111-1111-4111-8111-111111111111',
    );
    expect(result.data.brand).toBeNull();
  });

  it('archives product and excludes from public reads in PostgreSQL', async () => {
    await prisma.product.create({
      data: {
        id: '11111111-1111-4111-8111-111111111111',
        nameUz: 'ToArchive',
        dimension: ProductDimension.count,
        baseUnit: ProductBaseUnit.piece,
        baseQuantity: '1' as any,
        status: ProductStatus.active,
      },
    });
    await service.archiveProduct('11111111-1111-4111-8111-111111111111', '11111111-1111-4111-8111-111111111111');
    const list = await service.listProducts({} as any);
    expect(list.meta.total).toBe(0);
    await expect(service.getProduct('11111111-1111-4111-8111-111111111111')).rejects.toBeTruthy();
  });

  it('allows duplicate barcodes (no DB unique constraint)', async () => {
    await service.createProduct(
      { nameUz: 'A', dimension: ProductDimension.count, baseUnit: ProductBaseUnit.piece, baseQuantity: '1', barcode: 'dup' } as any,
      '11111111-1111-4111-8111-111111111111',
    );
    await service.createProduct(
      { nameUz: 'B', dimension: ProductDimension.count, baseUnit: ProductBaseUnit.piece, baseQuantity: '1', barcode: 'dup' } as any,
      '11111111-1111-4111-8111-111111111111',
    );
    const result = await service.listProducts({ barcode: 'dup' } as any);
    expect(result.meta.total).toBe(2);
  });
});
