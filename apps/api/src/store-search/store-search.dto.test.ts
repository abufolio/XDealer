import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';

import { createValidationPipe } from '../common/validation.pipe.js';
import { SearchProductsQueryDto } from './dto/search-products-query.dto.js';
import { ProductOffersQueryDto } from './dto/product-offers-query.dto.js';

const pipe = createValidationPipe();

async function expectValidationFailure(value: unknown, metatype: new () => unknown) {
  try {
    await pipe.transform(value, { type: 'query', metatype, data: '' });
    throw new Error('expected validation failure');
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).getResponse() as {
      code: string;
      details?: Array<{ field: string; issue: string }>;
    };
  }
}

describe('store search query DTOs', () => {
  it('accepts valid search filters', async () => {
    const result = await pipe.transform(
      {
        q: 'coke',
        brand: 'Coca-Cola',
        category: 'Beverages',
        barcode: '4780000000000',
        page: '2',
        limit: '50',
        sort: 'name',
      },
      { type: 'query', metatype: SearchProductsQueryDto, data: '' },
    );
    expect(result).toBeInstanceOf(SearchProductsQueryDto);
    expect((result as SearchProductsQueryDto).page).toBe(2);
  });

  it.each([
    ['page zero', { page: '0' }, 'page'],
    ['limit above max', { limit: '101' }, 'limit'],
    ['non-numeric page', { page: 'abc' }, 'page'],
    ['invalid sort', { sort: 'price_asc' }, 'sort'],
    ['overlong q', { q: 'x'.repeat(101) }, 'q'],
  ])('rejects %s', async (_name, value, field) => {
    const response = await expectValidationFailure(value, SearchProductsQueryDto);
    expect(response.details?.some((detail) => detail.field === field)).toBe(true);
  });

  it('rejects unknown query fields', async () => {
    const response = await expectValidationFailure(
      { regionId: '22222222-2222-4222-8222-222222222222' },
      SearchProductsQueryDto,
    );
    expect(response.details).toContainEqual({
      field: 'regionId',
      issue: 'whitelistValidation',
    });
  });

  it('accepts valid offer sorting and rejects invalid values', async () => {
    const ok = await pipe.transform(
      { sort: 'price_desc', page: '1', limit: '10' },
      { type: 'query', metatype: ProductOffersQueryDto, data: '' },
    );
    expect((ok as ProductOffersQueryDto).sort).toBe('price_desc');

    const response = await expectValidationFailure(
      { sort: 'name' },
      ProductOffersQueryDto,
    );
    expect(response.details?.some((detail) => detail.field === 'sort')).toBe(true);
  });
});
