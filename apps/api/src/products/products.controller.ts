import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import { CurrentAuth } from '../common/auth-context.js';
import type { AuthContext } from '../common/auth-context.js';
import { RequirePermission } from '../common/permissions.decorator.js';
import { Public } from '../auth/public.decorator.js';
import { ProductsService } from './products.service.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { ListProductsQueryDto } from './dto/list-products-query.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import type { ProductDetailEnvelope, ProductListEnvelope } from './products.types.js';

@Controller('products')
export class ProductsController {
  constructor(@Inject(ProductsService) private readonly products: ProductsService) {}

  @Public()
  @Get()
  list(@Query() query: ListProductsQueryDto): Promise<ProductListEnvelope> {
    return this.products.listProducts(query);
  }

  @Public()
  @Get(':id')
  getById(@Param('id', ParseUUIDPipe) id: string): Promise<ProductDetailEnvelope> {
    return this.products.getProduct(id);
  }

  @RequirePermission('catalog:create', { scope: 'platform' })
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Body() body: CreateProductDto,
  ): Promise<ProductDetailEnvelope> {
    return this.products.createProduct(body, auth.userId);
  }

  @RequirePermission('catalog:update', { scope: 'platform' })
  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateProductDto,
  ): Promise<ProductDetailEnvelope> {
    return this.products.updateProduct(id, body, auth.userId);
  }

  @RequirePermission('catalog:archive', { scope: 'platform' })
  @Post(':id/archive')
  archive(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ProductDetailEnvelope> {
    return this.products.archiveProduct(id, auth.userId);
  }
}
