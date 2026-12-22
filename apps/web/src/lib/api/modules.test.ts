import { describe, expect, it } from 'vitest';

import {
  completeRegistration,
  logout,
  refresh,
  requestOtp,
  verifyOtp,
} from './auth';
import { createApiClient, type FetchLike } from './client';
import {
  createCompany,
  getCompany,
  listCompanies,
  type Company,
} from './companies';
import { initiateContact } from './contact';
import {
  archiveOffer,
  confirmOffer,
  createOffer,
  getOffer,
  listOffers,
  updateOffer,
  type OfferView,
} from './dealer-offers';
import { getProduct, listProducts, type ProductView } from './products';
import { createMemorySessionStore } from './session';
import {
  listProductOffers,
  searchProducts,
  type StoreProductOffersData,
  type StoreSearchProductView,
} from './store-search';

interface RecordedCall {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body: unknown;
}

function mockFetch(handler: (call: RecordedCall) => Response): {
  readonly fetchImpl: FetchLike;
  readonly calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const fetchImpl: FetchLike = async (input, init = {}) => {
    const call: RecordedCall = {
      url: String(input),
      method: init.method ?? 'GET',
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    };
    calls.push(call);
    return handler(call);
  };
  return { fetchImpl, calls };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function expectNoCompanyHeader(call: RecordedCall): void {
  expect(call.headers.get('x-company-id')).toBeNull();
}

const COMPANY: Company = {
  id: 'company-1',
  type: 'dealer',
  name: 'Demo Dealer',
  stir: '123456789',
  legalAddress: null,
  regionId: null,
  districtId: null,
  logoUrl: null,
  description: null,
  status: 'pending',
  verifiedAt: null,
  verifiedBy: null,
  suspendedAt: null,
  suspendedReason: null,
  primaryUserId: 'user-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null,
};

const PRODUCT: ProductView = {
  id: 'product-1',
  name: 'Milk 1L',
  nameUz: 'Sut 1L',
  nameRu: 'Молоко 1л',
  brand: 'Demo',
  category: 'Dairy',
  dimension: 'volume',
  baseUnit: 'milliliter',
  baseQuantity: '1000.000',
  barcode: null,
  packagingType: 'tetra_pak',
  description: 'Demo product',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const OFFER: OfferView = {
  id: 'offer-1',
  companyId: 'company-1',
  productId: 'product-1',
  productName: 'Milk 1L',
  productDimension: 'volume',
  productBaseUnit: 'milliliter',
  productBaseQuantity: '1000.000',
  price: '12500.00',
  currency: 'UZS',
  sellingUnit: 'box',
  packQuantity: 6,
  minOrderQty: 2,
  availabilityStatus: 'in_stock',
  priceValidUntil: null,
  lastConfirmedAt: '2026-01-01T00:00:00.000Z',
  status: 'active',
  freshness: 'fresh',
  normalizedPrice: '2083.33',
  normalizedPriceBasis: 'per_liter',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('auth, companies, and products contracts', () => {
  it('calls the implemented auth, company, and product routes with exact payloads', async () => {
    const session = createMemorySessionStore();
    session.establish({ accessToken: 'access-1', refreshToken: 'refresh-1', expiresIn: 900 });
    const { fetchImpl, calls } = mockFetch((call) => {
      const path = call.url.split('?')[0] ?? call.url;
      if (path.endsWith('/auth/otp/request')) return jsonResponse({ data: { expiresIn: 300 } });
      if (path.endsWith('/auth/otp/verify')) {
        return jsonResponse({ data: { grant: 'grant-1', expiresIn: 300 } });
      }
      if (path.endsWith('/auth/complete')) {
        return jsonResponse({
          data: {
            accessToken: 'access-new',
            refreshToken: 'refresh-new',
            tokenType: 'Bearer',
            expiresIn: 900,
          },
        });
      }
      if (path.endsWith('/auth/refresh')) {
        return jsonResponse({
          data: {
            accessToken: 'access-2',
            refreshToken: 'refresh-2',
            tokenType: 'Bearer',
            expiresIn: 900,
          },
        });
      }
      if (path.endsWith('/auth/logout')) return new Response(null, { status: 204 });
      if (path === '/api/v1/companies' && call.method === 'GET') {
        return jsonResponse({
          data: [COMPANY],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        });
      }
      if (path === '/api/v1/companies/company-1') return jsonResponse({ data: COMPANY });
      if (path === '/api/v1/companies' && call.method === 'POST') {
        return jsonResponse({ data: COMPANY }, 201);
      }
      if (path === '/api/v1/products' && call.method === 'GET') {
        return jsonResponse({
          data: [PRODUCT],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        });
      }
      if (path === '/api/v1/products/product-1') return jsonResponse({ data: PRODUCT });
      return jsonResponse({ error: { code: 'UNEXPECTED', message: 'unexpected', requestId: 'r', timestamp: 't' } }, 500);
    });
    const client = createApiClient({ baseUrl: '/api/v1', session, fetchImpl });
    const options = { client };

    await expect(requestOtp({ phone: '+998901112233' }, options)).resolves.toEqual({
      expiresIn: 300,
    });
    await expect(
      verifyOtp({ phone: '+998901112233', code: '123456' }, options),
    ).resolves.toEqual({ grant: 'grant-1', expiresIn: 300 });
    await expect(
      completeRegistration({ grant: 'grant-1', fullName: 'Demo User' }, options),
    ).resolves.toEqual({
      accessToken: 'access-new',
      refreshToken: 'refresh-new',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    await expect(refresh('refresh-1', options)).resolves.toEqual({
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    await expect(logout(options)).resolves.toBeUndefined();

    expect(session.getSnapshot().accessToken).toBeNull();
    expect(session.getSnapshot().refreshToken).toBeNull();

    session.establish({ accessToken: 'access-3', refreshToken: 'refresh-3', expiresIn: 900 });

    await expect(listCompanies({ page: 1 }, options)).resolves.toMatchObject({
      data: [COMPANY],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    await expect(getCompany('company-1', options)).resolves.toEqual(COMPANY);
    await expect(
      createCompany(
        {
          type: 'dealer',
          name: 'Demo Dealer',
          stir: '123456789',
          legalAddress: null,
        },
        options,
      ),
    ).resolves.toEqual(COMPANY);
    await expect(
      listProducts({ q: 'milk', page: 2, sort: 'name' }, options),
    ).resolves.toMatchObject({ data: [PRODUCT] });
    await expect(getProduct('product-1', options)).resolves.toEqual(PRODUCT);

    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      'POST /api/v1/auth/otp/request',
      'POST /api/v1/auth/otp/verify',
      'POST /api/v1/auth/complete',
      'POST /api/v1/auth/refresh',
      'POST /api/v1/auth/logout',
      'GET /api/v1/companies?page=1',
      'GET /api/v1/companies/company-1',
      'POST /api/v1/companies',
      'GET /api/v1/products?page=2&q=milk&sort=name',
      'GET /api/v1/products/product-1',
    ]);

    // Public auth and catalog calls do not carry an access token.
    for (const index of [0, 1, 2, 3, 8, 9]) {
      expect(calls[index]!.headers.get('authorization')).toBeNull();
    }
    expect(calls[0]!.body).toEqual({ phone: '+998901112233' });
    expect(calls[1]!.body).toEqual({ phone: '+998901112233', code: '123456' });
    expect(calls[2]!.body).toEqual({ grant: 'grant-1', fullName: 'Demo User' });
    expect(calls[3]!.body).toEqual({ refreshToken: 'refresh-1' });
    expect(calls[4]!.headers.get('authorization')).toBe('Bearer access-1');
    for (const index of [5, 6, 7]) {
      expect(calls[index]!.headers.get('authorization')).toBe('Bearer access-3');
    }
    expect(calls[7]!.body).toEqual({
      type: 'dealer',
      name: 'Demo Dealer',
      stir: '123456789',
      legalAddress: null,
    });
    for (const call of calls) {
      expectNoCompanyHeader(call);
    }
  });

  it('does not auto-establish a session from auth transport calls', async () => {
    const session = createMemorySessionStore();
    const { fetchImpl } = mockFetch(() =>
      jsonResponse({
        data: {
          accessToken: 'access-new',
          refreshToken: 'refresh-new',
          tokenType: 'Bearer',
          expiresIn: 900,
        },
      }),
    );
    const client = createApiClient({ baseUrl: '/api/v1', session, fetchImpl });

    await completeRegistration({ grant: 'grant-1' }, { client });

    expect(session.getSnapshot()).toMatchObject({
      accessToken: null,
      refreshToken: null,
      generation: 0,
    });
  });
});

describe('store, contact, and dealer contracts', () => {
  it('calls company-scoped store, contact, and dealer routes with exact payloads', async () => {
    const session = createMemorySessionStore();
    session.establish({ accessToken: 'access-1', refreshToken: 'refresh-1', expiresIn: 900 });

    const searchResult: StoreSearchProductView = {
      id: 'product-1',
      name: 'Milk 1L',
      nameUz: 'Sut 1L',
      nameRu: 'Молоко 1л',
      brand: 'Demo',
      category: 'Dairy',
      dimension: 'volume',
      baseUnit: 'milliliter',
      baseQuantity: '1000.000',
      barcode: null,
      packagingType: 'tetra_pak',
      dealerCount: 2,
      comparisonBasis: 'per_liter',
      lowestNormalizedPrice: { amount: '2000.00', currency: 'UZS', basis: 'per_liter' },
      mostRecentOfferConfirmation: '2026-01-01T00:00:00.000Z',
    };

    const offersData: StoreProductOffersData = {
      product: {
        id: 'product-1',
        name: 'Milk 1L',
        nameUz: 'Sut 1L',
        nameRu: 'Молоко 1л',
        brand: 'Demo',
        category: 'Dairy',
        dimension: 'volume',
        baseUnit: 'milliliter',
        baseQuantity: '1000.000',
        barcode: null,
        packagingType: 'tetra_pak',
      },
      comparisonBasis: 'per_liter',
      offers: [
        {
          id: 'offer-1',
          dealer: { companyId: 'dealer-1', name: 'Demo Dealer', logoUrl: null },
          price: {
            amount: '12500.00',
            currency: 'UZS',
            sellingUnit: 'box',
            packQuantity: 6,
          },
          normalizedPrice: { amount: '2083.33', currency: 'UZS', basis: 'per_liter' },
          minOrderQty: 2,
          availabilityStatus: 'in_stock',
          freshness: 'fresh',
          lastConfirmedAt: '2026-01-01T00:00:00.000Z',
          priceValidUntil: null,
          contactChannels: { phone: true, telegram: false },
        },
      ],
    };

    const { fetchImpl, calls } = mockFetch((call) => {
      const path = call.url.split('?')[0] ?? call.url;
      if (path === '/api/v1/companies/company-1/search') {
        return jsonResponse({
          data: [searchResult],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        });
      }
      if (path === '/api/v1/companies/company-1/products/product-1/offers') {
        return jsonResponse({
          data: offersData,
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        });
      }
      if (path === '/api/v1/companies/company-1/offers/offer-1/contact') {
        return jsonResponse(
          {
            data: {
              id: 'contact-1',
              offerId: 'offer-1',
              channel: 'phone',
              destination: '+998901112233',
              occurredAt: '2026-01-01T00:00:00.000Z',
            },
          },
          201,
        );
      }
      if (path === '/api/v1/companies/company-1/offers' && call.method === 'GET') {
        return jsonResponse({
          data: [OFFER],
          meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
        });
      }
      if (path === '/api/v1/companies/company-1/offers' && call.method === 'POST') {
        return jsonResponse({ data: OFFER }, 201);
      }
      if (path === '/api/v1/companies/company-1/offers/offer-1' && call.method === 'GET') {
        return jsonResponse({ data: OFFER });
      }
      if (path === '/api/v1/companies/company-1/offers/offer-1' && call.method === 'PATCH') {
        return jsonResponse({ data: OFFER });
      }
      if (path === '/api/v1/companies/company-1/offers/offer-1/confirm') {
        return jsonResponse({ data: OFFER }, 201);
      }
      if (path === '/api/v1/companies/company-1/offers/offer-1/archive') {
        return jsonResponse({ data: OFFER }, 201);
      }
      return jsonResponse({ error: { code: 'UNEXPECTED', message: 'unexpected', requestId: 'r', timestamp: 't' } }, 500);
    });
    const client = createApiClient({ baseUrl: '/api/v1', session, fetchImpl });
    const options = { client };

    await expect(
      searchProducts('company-1', { q: 'milk', sort: 'name', page: 2 }, options),
    ).resolves.toMatchObject({ data: [searchResult] });
    await expect(
      listProductOffers('company-1', 'product-1', { sort: 'price_asc', limit: 10 }, options),
    ).resolves.toMatchObject({ data: offersData });
    await expect(
      initiateContact('company-1', 'offer-1', { channel: 'phone' }, options),
    ).resolves.toEqual({
      id: 'contact-1',
      offerId: 'offer-1',
      channel: 'phone',
      destination: '+998901112233',
      occurredAt: '2026-01-01T00:00:00.000Z',
    });

    await expect(
      listOffers(
        'company-1',
        { status: 'active', availabilityStatus: 'in_stock', productId: 'product-1' },
        options,
      ),
    ).resolves.toMatchObject({ data: [OFFER] });
    await expect(getOffer('company-1', 'offer-1', options)).resolves.toEqual(OFFER);
    await expect(
      createOffer(
        'company-1',
        {
          productId: 'product-1',
          price: '12500.00',
          sellingUnit: 'box',
          packQuantity: 6,
          minOrderQty: 2,
          availabilityStatus: 'in_stock',
          priceValidUntil: '2026-12-31',
        },
        options,
      ),
    ).resolves.toEqual(OFFER);
    await expect(
      updateOffer('company-1', 'offer-1', { price: '13000.00', packQuantity: null }, options),
    ).resolves.toEqual(OFFER);
    await expect(confirmOffer('company-1', 'offer-1', options)).resolves.toEqual(OFFER);
    await expect(archiveOffer('company-1', 'offer-1', options)).resolves.toEqual(OFFER);

    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      'GET /api/v1/companies/company-1/search?page=2&q=milk&sort=name',
      'GET /api/v1/companies/company-1/products/product-1/offers?limit=10&sort=price_asc',
      'POST /api/v1/companies/company-1/offers/offer-1/contact',
      'GET /api/v1/companies/company-1/offers?availabilityStatus=in_stock&productId=product-1&status=active',
      'GET /api/v1/companies/company-1/offers/offer-1',
      'POST /api/v1/companies/company-1/offers',
      'PATCH /api/v1/companies/company-1/offers/offer-1',
      'POST /api/v1/companies/company-1/offers/offer-1/confirm',
      'POST /api/v1/companies/company-1/offers/offer-1/archive',
    ]);

    expect(calls[2]!.body).toEqual({ channel: 'phone' });
    expect(calls[5]!.body).toEqual({
      productId: 'product-1',
      price: '12500.00',
      sellingUnit: 'box',
      packQuantity: 6,
      minOrderQty: 2,
      availabilityStatus: 'in_stock',
      priceValidUntil: '2026-12-31',
    });
    expect(calls[6]!.body).toEqual({ price: '13000.00', packQuantity: null });
    expect(calls[6]!.body).not.toHaveProperty('productId');
    expect(calls[7]!.body).toBeUndefined();
    expect(calls[8]!.body).toBeUndefined();
    for (const call of calls) {
      expect(call.headers.get('authorization')).toBe('Bearer access-1');
      expectNoCompanyHeader(call);
    }
  });
});
