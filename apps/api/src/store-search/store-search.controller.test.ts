import 'reflect-metadata';

import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { attachAuthContext } from '../common/auth-context.js';
import { REQUIRE_PERMISSION_KEY } from '../common/permissions.decorator.js';
import { PermissionsGuard } from '../auth/permissions.guard.js';
import { StoreSearchController } from './store-search.controller.js';
import type { StoreSearchService } from './store-search.service.js';
import type { SearchProductsQueryDto } from './dto/search-products-query.dto.js';
import type { ProductOffersQueryDto } from './dto/product-offers-query.dto.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const COMPANY_ID = '22222222-2222-4222-8222-222222222222';
const PRODUCT_ID = '33333333-3333-4333-8333-333333333333';

describe('StoreSearchController', () => {
  it('marks GET search as company-scoped search:read', () => {
    expect(
      Reflect.getMetadata(REQUIRE_PERMISSION_KEY, StoreSearchController.prototype.search),
    ).toEqual({
      permission: 'search:read',
      scope: 'company',
      companyParam: 'companyId',
    });
  });

  it('marks GET product offers as company-scoped search:read', () => {
    expect(
      Reflect.getMetadata(REQUIRE_PERMISSION_KEY, StoreSearchController.prototype.productOffers),
    ).toEqual({
      permission: 'search:read',
      scope: 'company',
      companyParam: 'companyId',
    });
  });

  it('delegates search with the authenticated user and route company', async () => {
    const service = {
      searchProducts: vi.fn().mockResolvedValue({ data: [], meta: {} }),
      listProductOffers: vi.fn(),
    } as unknown as StoreSearchService;
    const controller = new StoreSearchController(service);
    const query: SearchProductsQueryDto = { q: 'coke' };

    await controller.search({ userId: USER_ID, sessionId: 'session' }, COMPANY_ID, query);

    expect(service.searchProducts).toHaveBeenCalledWith(COMPANY_ID, USER_ID, query);
  });

  it('delegates product offers with authenticated user and route ids', async () => {
    const service = {
      searchProducts: vi.fn(),
      listProductOffers: vi.fn().mockResolvedValue({ data: {}, meta: {} }),
    } as unknown as StoreSearchService;
    const controller = new StoreSearchController(service);
    const query: ProductOffersQueryDto = { sort: 'price_desc' };

    await controller.productOffers(
      { userId: USER_ID, sessionId: 'session' },
      COMPANY_ID,
      PRODUCT_ID,
      query,
    );

    expect(service.listProductOffers).toHaveBeenCalledWith(
      COMPANY_ID,
      PRODUCT_ID,
      USER_ID,
      query,
    );
  });

  it('calls the authorization provider with search:read and the route companyId', async () => {
    const authorize = vi.fn().mockResolvedValue({ allowed: true });
    const guard = new PermissionsGuard(new Reflector(), { authorize } as never);
    const request: Record<PropertyKey, unknown> = {
      params: { companyId: COMPANY_ID },
    };
    attachAuthContext(request, {
      userId: USER_ID,
      sessionId: '44444444-4444-4444-8444-444444444444',
    });
    const context = {
      getType: () => 'http',
      getHandler: () => StoreSearchController.prototype.search,
      getClass: () => StoreSearchController,
      switchToHttp: () => ({ getRequest: () => request }),
    } as never;

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(authorize).toHaveBeenCalledWith({
      actorUserId: USER_ID,
      permission: 'search:read',
      companyId: COMPANY_ID,
    });
  });

  it('fails closed when search:read is not granted', async () => {
    const authorize = vi.fn().mockResolvedValue({ allowed: false });
    const guard = new PermissionsGuard(new Reflector(), { authorize } as never);
    const request: Record<PropertyKey, unknown> = {
      params: { companyId: COMPANY_ID },
    };
    attachAuthContext(request, {
      userId: USER_ID,
      sessionId: '44444444-4444-4444-8444-444444444444',
    });
    const context = {
      getType: () => 'http',
      getHandler: () => StoreSearchController.prototype.productOffers,
      getClass: () => StoreSearchController,
      switchToHttp: () => ({ getRequest: () => request }),
    } as never;

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
