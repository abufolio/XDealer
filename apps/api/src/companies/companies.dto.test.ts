import { describe, expect, it } from 'vitest';

import { BadRequestException } from '@nestjs/common';

import { CompanyType } from '../generated/prisma/enums.js';
import { createValidationPipe } from '../common/validation.pipe.js';
import { CreateCompanyDto } from './dto/create-company.dto.js';
import { ListCompaniesQueryDto } from './dto/list-companies-query.dto.js';
import { UpdateCompanyDto } from './dto/update-company.dto.js';

const pipe = createValidationPipe();

async function expectValidationFailure(
  value: unknown,
  metatype: new () => unknown,
  type: 'body' | 'query',
): Promise<{ code: string; details?: Array<{ field: string; issue: string }> }> {
  try {
    await pipe.transform(value, { type, metatype, data: '' });
    throw new Error('expected validation failure');
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).getResponse() as {
      code: string;
      details?: Array<{ field: string; issue: string }>;
    };
  }
}

describe('company DTOs', () => {
  it('accepts a valid create payload', async () => {
    const result = await pipe.transform(
      { type: CompanyType.store, name: '  Store Co  ' },
      { type: 'body', metatype: CreateCompanyDto, data: '' },
    );

    expect(result).toBeInstanceOf(CreateCompanyDto);
    expect((result as CreateCompanyDto).name).toBe('Store Co');
  });

  it('rejects unknown fields', async () => {
    const response = await expectValidationFailure(
      { type: CompanyType.store, name: 'Store Co', companyId: 'foreign' },
      CreateCompanyDto,
      'body',
    );

    expect(response.code).toBe('VALIDATION_FAILED');
    expect(response.details).toContainEqual({ field: 'companyId', issue: 'whitelistValidation' });
  });

  it('rejects an invalid company type', async () => {
    const response = await expectValidationFailure(
      { type: 'platform', name: 'Store Co' },
      CreateCompanyDto,
      'body',
    );

    expect(response.details).toContainEqual({ field: 'type', issue: 'isEnum' });
  });

  it('rejects a missing name', async () => {
    const response = await expectValidationFailure(
      { type: CompanyType.store },
      CreateCompanyDto,
      'body',
    );

    expect(response.details?.some((detail) => detail.field === 'name')).toBe(true);
  });

  it('rejects an invalid region id', async () => {
    const response = await expectValidationFailure(
      { type: CompanyType.store, name: 'Store Co', regionId: 'not-a-uuid' },
      CreateCompanyDto,
      'body',
    );

    expect(response.details).toContainEqual({ field: 'regionId', issue: 'isUuid' });
  });

  it('accepts a valid update payload', async () => {
    const result = await pipe.transform(
      { name: 'Updated', legalAddress: null },
      { type: 'body', metatype: UpdateCompanyDto, data: '' },
    );

    expect(result).toBeInstanceOf(UpdateCompanyDto);
    expect((result as UpdateCompanyDto).legalAddress).toBeNull();
  });

  it('rejects an empty update name', async () => {
    const response = await expectValidationFailure(
      { name: '   ' },
      UpdateCompanyDto,
      'body',
    );

    expect(response.details?.some((detail) => detail.field === 'name')).toBe(true);
  });

  it('uses default pagination values', async () => {
    const result = await pipe.transform({}, { type: 'query', metatype: ListCompaniesQueryDto, data: '' });

    expect(result).toBeInstanceOf(ListCompaniesQueryDto);
    const query = result as ListCompaniesQueryDto;
    expect(query.page).toBeUndefined();
    expect(query.limit).toBeUndefined();
  });

  it('rejects invalid pagination', async () => {
    const pageResponse = await expectValidationFailure(
      { page: '0' },
      ListCompaniesQueryDto,
      'query',
    );
    expect(pageResponse.details).toContainEqual({ field: 'page', issue: 'min' });

    const limitResponse = await expectValidationFailure(
      { limit: '101' },
      ListCompaniesQueryDto,
      'query',
    );
    expect(limitResponse.details).toContainEqual({ field: 'limit', issue: 'max' });
  });
});
