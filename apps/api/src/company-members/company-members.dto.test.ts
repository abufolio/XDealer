import { describe, expect, it } from 'vitest';

import { BadRequestException } from '@nestjs/common';

import { createValidationPipe } from '../common/validation.pipe.js';
import { AddCompanyMemberDto } from './dto/add-company-member.dto.js';
import { ListCompanyMembersQueryDto } from './dto/list-company-members-query.dto.js';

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

describe('company member DTOs', () => {
  it('accepts a valid add payload', async () => {
    const result = await pipe.transform(
      { userId: '11111111-1111-4111-8111-111111111111', roleId: '22222222-2222-4222-8222-222222222222' },
      { type: 'body', metatype: AddCompanyMemberDto, data: '' },
    );

    expect(result).toBeInstanceOf(AddCompanyMemberDto);
  });

  it('rejects unknown fields', async () => {
    const response = await expectValidationFailure(
      { userId: '11111111-1111-4111-8111-111111111111', roleId: '22222222-2222-4222-8222-222222222222', extra: 'x' },
      AddCompanyMemberDto,
      'body',
    );

    expect(response.code).toBe('VALIDATION_FAILED');
    expect(response.details).toContainEqual({ field: 'extra', issue: 'whitelistValidation' });
  });

  it('rejects an invalid user id', async () => {
    const response = await expectValidationFailure(
      { userId: 'not-a-uuid', roleId: '22222222-2222-4222-8222-222222222222' },
      AddCompanyMemberDto,
      'body',
    );

    expect(response.details).toContainEqual({ field: 'userId', issue: 'isUuid' });
  });

  it('uses default pagination values', async () => {
    const result = await pipe.transform({}, { type: 'query', metatype: ListCompanyMembersQueryDto, data: '' });

    expect(result).toBeInstanceOf(ListCompanyMembersQueryDto);
    const query = result as ListCompanyMembersQueryDto;
    expect(query.page).toBeUndefined();
    expect(query.limit).toBeUndefined();
  });

  it('rejects invalid pagination', async () => {
    const pageResponse = await expectValidationFailure(
      { page: '0' },
      ListCompanyMembersQueryDto,
      'query',
    );
    expect(pageResponse.details).toContainEqual({ field: 'page', issue: 'min' });

    const limitResponse = await expectValidationFailure(
      { limit: '101' },
      ListCompanyMembersQueryDto,
      'query',
    );
    expect(limitResponse.details).toContainEqual({ field: 'limit', issue: 'max' });
  });
});