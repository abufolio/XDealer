import 'reflect-metadata';

import { describe, expect, it, vi } from 'vitest';

import { IS_PUBLIC_KEY } from '../auth/public.decorator.js';
import { REQUIRE_PERMISSION_KEY } from '../common/permissions.decorator.js';
import { ProductsController } from './products.controller.js';
import type { ProductsService } from './products.service.js';
import type { ListProductsQueryDto } from './dto/list-products-query.dto.js';

describe('ProductsController', () => {
  it('delegates list', async () => {
    const service = { listProducts: vi.fn(), getProduct: vi.fn() } as unknown as ProductsService;
    const controller = new ProductsController(service);
    const query: ListProductsQueryDto = { page: 1 };
    (service.listProducts as ReturnType<typeof vi.fn>).mockResolvedValue({ data: [], meta: {} });
    const result = await controller.list(query);
    expect(service.listProducts).toHaveBeenCalledWith(query);
    expect(result).toBeDefined();
  });

  it('delegates detail', async () => {
    const service = { listProducts: vi.fn(), getProduct: vi.fn() } as unknown as ProductsService;
    const controller = new ProductsController(service);
    (service.getProduct as ReturnType<typeof vi.fn>).mockResolvedValue({ data: { id: 'x' } });
    const result = await controller.getById('11111111-1111-4111-8111-111111111111');
    expect(service.getProduct).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111');
    expect(result).toBeDefined();
  });

  it('marks GET /products as public', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, ProductsController.prototype.list)).toBe(true);
  });

  it('marks GET /products/:id as public', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, ProductsController.prototype.getById)).toBe(true);
  });

  it('does not mark the controller itself as public', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, ProductsController)).toBeUndefined();
  });

  it('marks create as platform catalog:create', () => {
    expect(Reflect.getMetadata(REQUIRE_PERMISSION_KEY, ProductsController.prototype.create)).toEqual({
      permission: 'catalog:create',
      scope: 'platform',
    });
  });

  it('marks update as platform catalog:update', () => {
    expect(Reflect.getMetadata(REQUIRE_PERMISSION_KEY, ProductsController.prototype.update)).toEqual({
      permission: 'catalog:update',
      scope: 'platform',
    });
  });

  it('marks archive as platform catalog:archive', () => {
    expect(Reflect.getMetadata(REQUIRE_PERMISSION_KEY, ProductsController.prototype.archive)).toEqual({
      permission: 'catalog:archive',
      scope: 'platform',
    });
  });
});