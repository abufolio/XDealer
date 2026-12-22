import {
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';

import { CurrentAuth } from '../common/auth-context.js';
import type { AuthContext } from '../common/auth-context.js';
import { RequirePermission } from '../common/permissions.decorator.js';
import { StoreSearchService } from './store-search.service.js';
import { SearchProductsQueryDto } from './dto/search-products-query.dto.js';
import { ProductOffersQueryDto } from './dto/product-offers-query.dto.js';
import type {
  StoreProductOffersEnvelope,
  StoreSearchProductListEnvelope,
} from './store-search.types.js';

@Controller('companies/:companyId')
export class StoreSearchController {
  constructor(
    @Inject(StoreSearchService) private readonly service: StoreSearchService,
  ) {}

  @RequirePermission('search:read', {
    scope: 'company',
    companyParam: 'companyId',
  })
  @Get('search')
  search(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Query() query: SearchProductsQueryDto,
  ): Promise<StoreSearchProductListEnvelope> {
    return this.service.searchProducts(companyId, auth.userId, query);
  }

  @RequirePermission('search:read', {
    scope: 'company',
    companyParam: 'companyId',
  })
  @Get('products/:productId/offers')
  productOffers(
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Query() query: ProductOffersQueryDto,
  ): Promise<StoreProductOffersEnvelope> {
    return this.service.listProductOffers(companyId, productId, auth.userId, query);
  }
}
