import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { RateLimitedException } from '../common/rate-limit.exception.js';
import { ContactEventsService } from './contact-events.service.js';
import { ContactRateLimiter } from './contact-rate-limiter.js';
import type {
  ContactEventsRepository,
  CreateContactEventData,
} from './contact-events.repository.js';
import type { StoreContextResolver } from '../store-search/store-context.resolver.js';

const NOW = new Date('2026-12-21T10:00:00.000Z');
const USER_ID = '11111111-1111-4111-8111-111111111111';
const COMPANY_ID = '22222222-2222-4222-8222-222222222222';
const OFFER_ID = '33333333-3333-4333-8333-333333333333';
const DEALER_COMPANY_ID = '44444444-4444-4444-8444-444444444444';
const DEALER_ID = '55555555-5555-4555-8555-555555555555';
const PRODUCT_ID = '66666666-6666-4666-8666-666666666666';
const REGION_ID = '77777777-7777-4777-8777-777777777777';

function makeOffer(overrides: Record<string, unknown> = {}) {
  return {
    id: OFFER_ID,
    companyId: DEALER_COMPANY_ID,
    productId: PRODUCT_ID,
    status: 'active',
    priceValidUntil: null,
    lastConfirmedAt: new Date(NOW.getTime() - 86_400_000),
    ...overrides,
  };
}

function makeProduct(overrides: Record<string, unknown> = {}) {
  return { id: PRODUCT_ID, status: 'active', ...overrides };
}

function makeDealerCompany(overrides: Record<string, unknown> = {}) {
  return {
    id: DEALER_COMPANY_ID,
    type: 'dealer',
    status: 'verified',
    deletedAt: null,
    regionId: REGION_ID,
    ...overrides,
  };
}

function makeDealer(overrides: Record<string, unknown> = {}) {
  return {
    id: DEALER_ID,
    companyId: DEALER_COMPANY_ID,
    phone: '+998901112233',
    telegramUsername: 'dealer_tg',
    ...overrides,
  };
}

describe('ContactEventsService unit', () => {
  let nowMs: number;
  let resolver: { resolve: ReturnType<typeof vi.fn> };
  let repository: {
    transaction: ReturnType<typeof vi.fn>;
    lockStoreCompany: ReturnType<typeof vi.fn>;
    lockStoreMembership: ReturnType<typeof vi.fn>;
    findOfferTarget: ReturnType<typeof vi.fn>;
    lockDealerCompany: ReturnType<typeof vi.fn>;
    lockProduct: ReturnType<typeof vi.fn>;
    lockOffer: ReturnType<typeof vi.fn>;
    lockDealerProfile: ReturnType<typeof vi.fn>;
    loadOffer: ReturnType<typeof vi.fn>;
    loadProduct: ReturnType<typeof vi.fn>;
    loadCompany: ReturnType<typeof vi.fn>;
    loadDealer: ReturnType<typeof vi.fn>;
    createContactEvent: ReturnType<typeof vi.fn>;
  };
  let service: ContactEventsService;

  beforeEach(() => {
    nowMs = NOW.getTime();
    resolver = {
      resolve: vi.fn().mockResolvedValue({ companyId: COMPANY_ID, regionId: REGION_ID }),
    };
    repository = {
      transaction: vi.fn(async (operation: (tx: unknown) => Promise<unknown>) =>
        operation({}),
      ),
      lockStoreCompany: vi.fn().mockResolvedValue({
        id: COMPANY_ID,
        type: 'store',
        regionId: REGION_ID,
        deletedAt: null,
      }),
      lockStoreMembership: vi.fn().mockResolvedValue({ id: 'member-1', status: 'active' }),
      findOfferTarget: vi.fn().mockResolvedValue({
        id: OFFER_ID,
        companyId: DEALER_COMPANY_ID,
        productId: PRODUCT_ID,
      }),
      lockDealerCompany: vi.fn().mockResolvedValue(true),
      lockProduct: vi.fn().mockResolvedValue(true),
      lockOffer: vi.fn().mockResolvedValue(true),
      lockDealerProfile: vi.fn().mockResolvedValue(true),
      loadOffer: vi.fn().mockResolvedValue(makeOffer()),
      loadProduct: vi.fn().mockResolvedValue(makeProduct()),
      loadCompany: vi.fn().mockResolvedValue(makeDealerCompany()),
      loadDealer: vi.fn().mockResolvedValue(makeDealer()),
      createContactEvent: vi.fn(async (_tx: unknown, input: CreateContactEventData) => ({
        id: 'event-1',
        offerId: input.offerId,
        channel: input.channel,
        occurredAt: input.occurredAt,
      })),
    };
    const limiter = new ContactRateLimiter(() => new Date(nowMs));
    service = new ContactEventsService(
      resolver as unknown as StoreContextResolver,
      repository as unknown as ContactEventsRepository,
      limiter,
      () => new Date(nowMs),
    );
  });

  it('selects the dealer phone and returns only the private response fields', async () => {
    repository.loadDealer.mockResolvedValue(
      makeDealer({ phone: ' +998901112233 ', telegramUsername: 'dealer_secret_tg' }),
    );

    const result = await service.createContact(COMPANY_ID, OFFER_ID, USER_ID, {
      channel: 'phone',
    });

    expect(result).toEqual({
      data: {
        id: 'event-1',
        offerId: OFFER_ID,
        channel: 'phone',
        destination: '+998901112233',
        occurredAt: NOW.toISOString(),
      },
    });
    expect(Object.keys(result.data).sort()).toEqual([
      'channel',
      'destination',
      'id',
      'occurredAt',
      'offerId',
    ]);
    expect(JSON.stringify(result)).not.toContain('dealer_secret_tg');
    expect(JSON.stringify(result)).not.toContain(DEALER_COMPANY_ID);
    expect(repository.createContactEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        storeUserId: USER_ID,
        storeCompanyId: COMPANY_ID,
        offerId: OFFER_ID,
        channel: 'phone',
        occurredAt: NOW,
      }),
    );
    const eventInput = repository.createContactEvent.mock.calls[0]![1];
    expect(Object.keys(eventInput).sort()).toEqual([
      'channel',
      'id',
      'occurredAt',
      'offerId',
      'storeCompanyId',
      'storeUserId',
    ]);
  });

  it('selects the dealer Telegram username and does not return the phone', async () => {
    repository.loadDealer.mockResolvedValue(
      makeDealer({ phone: '+998901112233', telegramUsername: ' dealer_tg ' }),
    );

    const result = await service.createContact(COMPANY_ID, OFFER_ID, USER_ID, {
      channel: 'telegram',
    });

    expect(result.data.channel).toBe('telegram');
    expect(result.data.destination).toBe('dealer_tg');
    expect(JSON.stringify(result)).not.toContain('+998901112233');
  });

  it.each([null, '', '   ', 'not-a-phone'])(
    'rejects a missing or invalid dealer phone (%s) and creates no event',
    async (phone) => {
      repository.loadDealer.mockResolvedValue(makeDealer({ phone }));

      await expect(
        service.createContact(COMPANY_ID, OFFER_ID, USER_ID, { channel: 'phone' }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(repository.createContactEvent).not.toHaveBeenCalled();
    },
  );

  it.each([null, '', '   ', 'bad username', 'bad-name', '@', 'x'.repeat(65)])(
    'rejects a missing or invalid Telegram username (%s) and creates no event',
    async (telegramUsername) => {
      repository.loadDealer.mockResolvedValue(makeDealer({ telegramUsername }));

      await expect(
        service.createContact(COMPANY_ID, OFFER_ID, USER_ID, { channel: 'telegram' }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(repository.createContactEvent).not.toHaveBeenCalled();
    },
  );

  it.each(['sms', '', null, undefined, 123])(
    'rejects an invalid channel (%s) before any database work',
    async (channel) => {
      await expect(
        service.createContact(COMPANY_ID, OFFER_ID, USER_ID, { channel } as never),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repository.transaction).not.toHaveBeenCalled();
      expect(repository.createContactEvent).not.toHaveBeenCalled();
    },
  );

  it('rejects malformed route or user ids', async () => {
    await expect(
      service.createContact('bad', OFFER_ID, USER_ID, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.createContact(COMPANY_ID, 'bad', USER_ID, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.createContact(COMPANY_ID, OFFER_ID, 'bad', { channel: 'phone' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.transaction).not.toHaveBeenCalled();
  });

  it('propagates missing store context failures and creates no event', async () => {
    resolver.resolve.mockRejectedValueOnce(new NotFoundException());

    await expect(
      service.createContact(COMPANY_ID, OFFER_ID, USER_ID, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.transaction).not.toHaveBeenCalled();
  });

  it('revalidates active membership inside the transaction', async () => {
    repository.lockStoreMembership.mockResolvedValue({ id: 'member-1', status: 'removed' });

    await expect(
      service.createContact(COMPANY_ID, OFFER_ID, USER_ID, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.lockDealerCompany).not.toHaveBeenCalled();
    expect(repository.createContactEvent).not.toHaveBeenCalled();
  });

  it('revalidates store company type inside the transaction', async () => {
    repository.lockStoreCompany.mockResolvedValue({
      id: COMPANY_ID,
      type: 'dealer',
      regionId: REGION_ID,
      deletedAt: null,
    });

    await expect(
      service.createContact(COMPANY_ID, OFFER_ID, USER_ID, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.createContactEvent).not.toHaveBeenCalled();
  });

  it('revalidates a non-null store region inside the transaction', async () => {
    repository.lockStoreCompany.mockResolvedValue({
      id: COMPANY_ID,
      type: 'store',
      regionId: null,
      deletedAt: null,
    });

    await expect(
      service.createContact(COMPANY_ID, OFFER_ID, USER_ID, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(repository.createContactEvent).not.toHaveBeenCalled();
  });

  type IneligibleOverride = {
    readonly findOfferTarget?: null;
    readonly offer?: unknown;
    readonly product?: unknown;
    readonly company?: unknown;
    readonly dealer?: unknown;
  };

  it.each<[string, IneligibleOverride]>([
    ['missing offer target', { findOfferTarget: null }],
    ['archived offer', { offer: makeOffer({ status: 'archived' }) }],
    ['archived product', { product: makeProduct({ status: 'archived' }) }],
    ['unverified dealer', { company: makeDealerCompany({ status: 'pending' }) }],
    ['suspended dealer', { company: makeDealerCompany({ status: 'suspended' }) }],
    ['deleted dealer', { company: makeDealerCompany({ deletedAt: NOW }) }],
    ['wrong company type', { company: makeDealerCompany({ type: 'store' }) }],
    ['missing dealer profile', { dealer: null }],
    ['region mismatch', { company: makeDealerCompany({ regionId: 'other-region' }) }],
    [
      'expired offer date',
      { offer: makeOffer({ priceValidUntil: new Date('2026-12-20T00:00:00.000Z') }) },
    ],
    [
      'stale 15 day offer',
      { offer: makeOffer({ lastConfirmedAt: new Date(NOW.getTime() - 15 * 86_400_000) }) },
    ],
    ['missing dealer companyId match', { dealer: makeDealer({ companyId: 'other' }) }],
  ])('rejects ineligible offer: %s', async (_name, overrides) => {
    if (overrides.findOfferTarget === null) {
      repository.findOfferTarget.mockResolvedValue(null);
    }
    if (overrides.offer !== undefined) {
      repository.loadOffer.mockResolvedValue(overrides.offer);
    }
    if (overrides.product !== undefined) {
      repository.loadProduct.mockResolvedValue(overrides.product);
    }
    if (overrides.company !== undefined) {
      repository.loadCompany.mockResolvedValue(overrides.company);
    }
    if (overrides.dealer !== undefined) {
      repository.loadDealer.mockResolvedValue(overrides.dealer);
    }

    await expect(
      service.createContact(COMPANY_ID, OFFER_ID, USER_ID, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.createContactEvent).not.toHaveBeenCalled();
  });

  it('accepts an out-of-stock eligible offer', async () => {
    repository.loadOffer.mockResolvedValue(makeOffer({ availabilityStatus: 'out_of_stock' }));

    const result = await service.createContact(COMPANY_ID, OFFER_ID, USER_ID, {
      channel: 'phone',
    });
    expect(result.data.id).toBe('event-1');
    expect(repository.createContactEvent).toHaveBeenCalledTimes(1);
  });

  it('applies the 30 per minute limit and does not write an event when limited', async () => {
    for (let index = 0; index < 30; index += 1) {
      await service.createContact(COMPANY_ID, OFFER_ID, USER_ID, { channel: 'phone' });
    }
    expect(repository.createContactEvent).toHaveBeenCalledTimes(30);

    await expect(
      service.createContact(COMPANY_ID, OFFER_ID, USER_ID, { channel: 'phone' }),
    ).rejects.toBeInstanceOf(RateLimitedException);
    expect(repository.createContactEvent).toHaveBeenCalledTimes(30);
    expect(repository.transaction).toHaveBeenCalledTimes(30);
  });

  it('returns no response when ContactEvent creation fails and rolls back', async () => {
    repository.createContactEvent.mockRejectedValueOnce(new Error('insert failed'));

    await expect(
      service.createContact(COMPANY_ID, OFFER_ID, USER_ID, { channel: 'phone' }),
    ).rejects.toThrow('insert failed');
  });

  it('returns no destination when the transaction fails to commit', async () => {
    repository.transaction.mockImplementationOnce(async (operation: (tx: unknown) => Promise<unknown>) => {
      await operation({});
      throw new Error('commit failed');
    });

    await expect(
      service.createContact(COMPANY_ID, OFFER_ID, USER_ID, { channel: 'phone' }),
    ).rejects.toThrow('commit failed');
  });
});
