import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';

import { createValidationPipe } from '../common/validation.pipe.js';
import { CreateContactEventDto } from './dto/create-contact-event.dto.js';

const pipe = createValidationPipe();

async function expectValidationFailure(value: unknown) {
  try {
    await pipe.transform(value, { type: 'body', metatype: CreateContactEventDto, data: '' });
    throw new Error('expected validation failure');
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).getResponse() as {
      code: string;
      details?: Array<{ field: string; issue: string }>;
    };
  }
}

describe('CreateContactEventDto', () => {
  it.each(['phone', 'telegram'])('accepts channel=%s', async (channel) => {
    const result = await pipe.transform(
      { channel },
      { type: 'body', metatype: CreateContactEventDto, data: '' },
    );
    expect(result).toBeInstanceOf(CreateContactEventDto);
    expect((result as CreateContactEventDto).channel).toBe(channel);
  });

  it('rejects a missing channel', async () => {
    const response = await expectValidationFailure({});
    expect(response.code).toBe('VALIDATION_FAILED');
    expect(response.details?.some((detail) => detail.field === 'channel')).toBe(true);
  });

  it('rejects an unsupported channel', async () => {
    const response = await expectValidationFailure({ channel: 'sms' });
    expect(response.details?.some((detail) => detail.field === 'channel')).toBe(true);
  });

  it('rejects client-supplied identity or destination fields', async () => {
    const response = await expectValidationFailure({
      channel: 'phone',
      companyId: '11111111-1111-4111-8111-111111111111',
      storeUserId: '22222222-2222-4222-8222-222222222222',
      dealerCompanyId: '33333333-3333-4333-8333-333333333333',
      regionId: '44444444-4444-4444-8444-444444444444',
    });
    expect(response.details).toEqual(
      expect.arrayContaining([
        { field: 'companyId', issue: 'whitelistValidation' },
        { field: 'storeUserId', issue: 'whitelistValidation' },
        { field: 'dealerCompanyId', issue: 'whitelistValidation' },
        { field: 'regionId', issue: 'whitelistValidation' },
      ]),
    );
  });
});
