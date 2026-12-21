import { describe, expect, it } from 'vitest';

import { BadRequestException } from '@nestjs/common';

import { SellingUnit, AvailabilityStatus } from '../generated/prisma/enums.js';
import { createValidationPipe } from '../common/validation.pipe.js';
import { CreateOfferDto } from './dto/create-offer.dto.js';
import { UpdateOfferDto } from './dto/update-offer.dto.js';
import { ListOffersQueryDto } from './dto/list-offers-query.dto.js';

const pipe = createValidationPipe();

async function expectValidationFailure(value: unknown, metatype: new () => unknown, type: 'body' | 'query') {
  try {
    await pipe.transform(value, { type, metatype, data: '' });
    throw new Error('expected validation failure');
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).getResponse() as { code: string; details?: Array<{ field: string; issue: string }> };
  }
}

describe('dealer offer DTOs', () => {
  it('accepts a valid create payload', async () => {
    const result = await pipe.transform(
      {
        productId: '11111111-1111-4111-8111-111111111111',
        price: '10.00',
        sellingUnit: SellingUnit.piece,
        minOrderQty: 1,
        availabilityStatus: AvailabilityStatus.in_stock,
        priceValidUntil: null,
      },
      { type: 'body', metatype: CreateOfferDto, data: '' },
    );
    expect(result).toBeInstanceOf(CreateOfferDto);
    expect((result as CreateOfferDto).priceValidUntil).toBeNull();
  });

  it('rejects unknown fields', async () => {
    const response = await expectValidationFailure(
      {
        productId: '11111111-1111-4111-8111-111111111111',
        price: '10.00',
        sellingUnit: SellingUnit.piece,
        minOrderQty: 1,
        availabilityStatus: AvailabilityStatus.in_stock,
        currency: 'USD',
      },
      CreateOfferDto,
      'body',
    );
    expect(response.details).toContainEqual({ field: 'currency', issue: 'whitelistValidation' });
  });

  it('rejects invalid price format', async () => {
    const response = await expectValidationFailure(
      {
        productId: '11111111-1111-4111-8111-111111111111',
        price: '10.123',
        sellingUnit: SellingUnit.piece,
        minOrderQty: 1,
        availabilityStatus: AvailabilityStatus.in_stock,
      },
      CreateOfferDto,
      'body',
    );
    expect(response.details?.some((detail) => detail.field === 'price')).toBe(true);
  });

  it('accepts explicit null in update', async () => {
    const result = await pipe.transform(
      { priceValidUntil: null },
      { type: 'body', metatype: UpdateOfferDto, data: '' },
    );
    expect((result as UpdateOfferDto).priceValidUntil).toBeNull();
  });

  it('rejects invalid pagination', async () => {
    const response = await expectValidationFailure({ limit: '101' }, ListOffersQueryDto, 'query');
    expect(response.details).toContainEqual({ field: 'limit', issue: 'max' });
  });
});
