import type { Page } from '@playwright/test';

import {
  MOCK_DEALER_B_ID,
  MOCK_DEALER_ID,
  MOCK_NOW,
  MOCK_PRODUCT_ID,
  MOCK_STORE_ID,
  comparisonOffer,
  contactInitiation,
  dealerCompany,
  errorReply,
  installMockApi,
  json,
  pageEnvelope,
  productOffersResponse,
  productView,
  searchProduct,
  storeCompany,
  type MockApi,
  type MockHandler,
} from './mock-api';

/**
 * Shared stateful synthetic fixture for Dealer-to-Store browser tests.
 *
 * It models only existing approved API behavior: Dealer mutations change the
 * shared offer state, and Store discovery/comparison/contact responses are
 * derived from that same state. It is a browser-level synthetic backend, not a
 * PostgreSQL-backed integration test.
 */
export interface SharedOffer {
  id: string;
  companyId: string;
  productId: string;
  productName: string;
  productDimension: 'count' | 'mass' | 'volume';
  productBaseUnit: 'piece' | 'gram' | 'milliliter';
  productBaseQuantity: string;
  price: string;
  currency: 'UZS';
  sellingUnit: 'piece' | 'box';
  packQuantity: number | null;
  minOrderQty: number;
  availabilityStatus: 'in_stock' | 'out_of_stock';
  priceValidUntil: string | null;
  lastConfirmedAt: string;
  status: 'active' | 'archived';
  freshness: 'fresh' | 'update_recommended' | 'stale' | 'excluded';
  createdAt: string;
  updatedAt: string;
}

export interface SharedDealerStoreState {
  offers: SharedOffer[];
  contacts: Array<{
    companyId: string;
    offerId: string;
    channel: string;
    destination: string;
  }>;
  suspendedCompanyIds: Set<string>;
  companies: Record<string, unknown>[];
}

export const FIXTURE_PRODUCT = {
  id: MOCK_PRODUCT_ID,
  name: 'Coca-Cola 1.5 L',
  nameUz: 'Coca-Cola 1.5 L',
  nameRu: 'Кока-Кола 1,5 л',
  dimension: 'volume' as const,
  baseUnit: 'milliliter' as const,
  baseQuantity: '1500.000',
};

function round2(value: number): string {
  return (Math.round((value + Number.EPSILON) * 100) / 100).toFixed(2);
}

/** API money strings carry two fractional digits. */
function money2(value: unknown): string {
  if (typeof value === 'string' && /^\d+(\.\d{1,2})?$/.test(value.trim())) {
    return Number(value.trim()).toFixed(2);
  }
  return typeof value === 'string' ? value : '';
}

/** Independently derived normalized price for the fixture product. */
export function expectedNormalized(offer: Pick<SharedOffer, 'price' | 'sellingUnit' | 'packQuantity'>): {
  amount: string;
  basis: 'per_liter';
} {
  const price = Number(offer.price);
  const pack = offer.sellingUnit === 'box' ? (offer.packQuantity ?? 0) : 1;
  const totalMl = pack * Number(FIXTURE_PRODUCT.baseQuantity);
  // Volume product: price per liter = price * 1000 / total milliliters.
  return { amount: round2((price * 1000) / totalMl), basis: 'per_liter' };
}

export function sharedOffer(overrides: Partial<SharedOffer> = {}): SharedOffer {
  return {
    id: '30000000-0000-4000-8000-000000000101',
    companyId: MOCK_DEALER_ID,
    productId: MOCK_PRODUCT_ID,
    productName: FIXTURE_PRODUCT.name,
    productDimension: 'volume',
    productBaseUnit: 'milliliter',
    productBaseQuantity: FIXTURE_PRODUCT.baseQuantity,
    price: '60000.00',
    currency: 'UZS',
    sellingUnit: 'box',
    packQuantity: 6,
    minOrderQty: 2,
    availabilityStatus: 'in_stock',
    priceValidUntil: null,
    lastConfirmedAt: MOCK_NOW,
    status: 'active',
    freshness: 'fresh',
    createdAt: MOCK_NOW,
    updatedAt: MOCK_NOW,
    ...overrides,
  };
}

export function createSharedState(overrides: {
  offers?: readonly SharedOffer[];
  companies?: readonly unknown[];
} = {}): SharedDealerStoreState {
  const companies = [
    ...(overrides.companies ?? [
      storeCompany({ name: 'Store Co' }),
      dealerCompany({ name: 'Dealer Co' }),
      dealerCompany({
        id: MOCK_DEALER_B_ID,
        name: 'Second Dealer',
        primaryUserId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      }),
    ]),
  ] as Record<string, unknown>[];
  return {
    offers: [...(overrides.offers ?? [sharedOffer()])],
    contacts: [],
    suspendedCompanyIds: new Set<string>(),
    companies,
  };
}

function dealerOfferView(offer: SharedOffer, state: SharedDealerStoreState): Record<string, unknown> {
  const normalized = expectedNormalized(offer);
  return {
    id: offer.id,
    companyId: offer.companyId,
    productId: offer.productId,
    productName: offer.productName,
    productDimension: offer.productDimension,
    productBaseUnit: offer.productBaseUnit,
    productBaseQuantity: offer.productBaseQuantity,
    price: offer.price,
    currency: offer.currency,
    sellingUnit: offer.sellingUnit,
    packQuantity: offer.packQuantity,
    minOrderQty: offer.minOrderQty,
    availabilityStatus: offer.availabilityStatus,
    priceValidUntil: offer.priceValidUntil,
    lastConfirmedAt: offer.lastConfirmedAt,
    status: offer.status,
    freshness: offer.freshness,
    normalizedPrice: normalized.amount,
    normalizedPriceBasis: normalized.basis,
    createdAt: offer.createdAt,
    updatedAt: offer.updatedAt,
    dealerName: state.companies.find((item) => item['id'] === offer.companyId)?.['name'],
  };
}

function storeOffer(
  offer: SharedOffer,
  state: SharedDealerStoreState,
): Record<string, unknown> {
  const company = state.companies.find((item) => item['id'] === offer.companyId);
  const suspended = state.suspendedCompanyIds.has(offer.companyId);
  const normalized = expectedNormalized(offer);
  return comparisonOffer({
    id: offer.id,
    dealer: {
      companyId: offer.companyId,
      name: typeof company?.['name'] === 'string' ? company['name'] : 'Dealer',
      logoUrl: null,
    },
    price: {
      amount: offer.price,
      currency: offer.currency,
      sellingUnit: offer.sellingUnit,
      packQuantity: offer.sellingUnit === 'box' ? offer.packQuantity : null,
    },
    normalizedPrice: {
      amount: normalized.amount,
      currency: 'UZS',
      basis: normalized.basis,
    },
    minOrderQty: offer.minOrderQty,
    availabilityStatus: suspended ? 'out_of_stock' : offer.availabilityStatus,
    freshness: offer.freshness,
    lastConfirmedAt: offer.lastConfirmedAt,
    priceValidUntil: offer.priceValidUntil,
    contactChannels: {
      phone: !suspended && offer.availabilityStatus === 'in_stock',
      telegram: false,
    },
  });
}

function isStoreEligible(offer: SharedOffer, state: SharedDealerStoreState): boolean {
  if (offer.status !== 'active' || offer.freshness === 'excluded') {
    return false;
  }
  return !state.suspendedCompanyIds.has(offer.companyId);
}

function findOffer(
  state: SharedDealerStoreState,
  companyId: string,
  offerId: string,
): SharedOffer | undefined {
  return state.offers.find((offer) => offer.id === offerId && offer.companyId === companyId);
}

function updateOffer(
  state: SharedDealerStoreState,
  offer: SharedOffer,
  body: Record<string, unknown>,
): SharedOffer {
  const next: SharedOffer = {
    ...offer,
    ...(typeof body['price'] === 'string' ? { price: money2(body['price']) } : {}),
    ...(body['sellingUnit'] === 'box' || body['sellingUnit'] === 'piece'
      ? { sellingUnit: body['sellingUnit'] }
      : {}),
    ...(body['packQuantity'] === null
      ? { packQuantity: null }
      : typeof body['packQuantity'] === 'number'
        ? { packQuantity: body['packQuantity'] }
        : {}),
    ...(typeof body['minOrderQty'] === 'number' ? { minOrderQty: body['minOrderQty'] } : {}),
    ...(body['availabilityStatus'] === 'in_stock' || body['availabilityStatus'] === 'out_of_stock'
      ? { availabilityStatus: body['availabilityStatus'] }
      : {}),
    ...(body['priceValidUntil'] === null || typeof body['priceValidUntil'] === 'string'
      ? { priceValidUntil: body['priceValidUntil'] }
      : {}),
    updatedAt: '2026-12-24T10:00:00.000Z',
  };
  const index = state.offers.findIndex((item) => item.id === offer.id);
  state.offers[index] = next;
  return next;
}

/** Handlers that keep one shared state across Dealer and Store pages. */
export function sharedHandlers(state: SharedDealerStoreState): Record<string, MockHandler> {
  const byId = (): Record<string, unknown>[] =>
    state.companies.map((company) => ({ ...company }));

  return {
    'GET /companies': () => json(pageEnvelope(byId())),
    'GET /companies/:id': ({ path }) => {
      const id = path.split('/')[2];
      const found = state.companies.find((company) => company['id'] === id);
      return found === undefined ? errorReply(404, 'RESOURCE_NOT_FOUND') : json({ data: found });
    },
    'GET /products': () => json(pageEnvelope([productView()])),
    'GET /companies/:id/offers': ({ path }) => {
      const companyId = path.split('/')[2];
      return json(
        pageEnvelope(
          state.offers
            .filter((offer) => offer.companyId === companyId)
            .map((offer) => dealerOfferView(offer, state)),
        ),
      );
    },
    'GET /companies/:id/offers/:offerId': ({ path }) => {
      const parts = path.split('/');
      const found = findOffer(state, parts[2] ?? '', parts[4] ?? '');
      return found === undefined
        ? errorReply(404, 'RESOURCE_NOT_FOUND')
        : json({ data: dealerOfferView(found, state) });
    },
    'POST /companies/:id/offers': ({ path, request }) => {
      const companyId = path.split('/')[2] ?? '';
      const body = JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
      const duplicate = state.offers.some(
        (offer) =>
          offer.companyId === companyId &&
          offer.productId === body['productId'] &&
          offer.status === 'active',
      );
      if (duplicate) {
        return errorReply(409, 'OFFER_DUPLICATE');
      }
      const created = sharedOffer({
        id: crypto.randomUUID(),
        companyId,
        productId: String(body['productId'] ?? FIXTURE_PRODUCT.id),
        price: money2(body['price'] ?? ''),
        sellingUnit: body['sellingUnit'] === 'box' ? 'box' : 'piece',
        packQuantity: typeof body['packQuantity'] === 'number' ? body['packQuantity'] : null,
        minOrderQty: Number(body['minOrderQty'] ?? 1),
        availabilityStatus: body['availabilityStatus'] === 'out_of_stock' ? 'out_of_stock' : 'in_stock',
        priceValidUntil: typeof body['priceValidUntil'] === 'string' ? body['priceValidUntil'] : null,
        lastConfirmedAt: MOCK_NOW,
        freshness: 'fresh',
        createdAt: '2026-12-24T10:00:00.000Z',
        updatedAt: '2026-12-24T10:00:00.000Z',
      });
      state.offers.push(created);
      return json({ data: dealerOfferView(created, state) }, 201);
    },
    'PATCH /companies/:id/offers/:offerId': ({ path, request }) => {
      const parts = path.split('/');
      const offer = findOffer(state, parts[2] ?? '', parts[4] ?? '');
      if (offer === undefined) {
        return errorReply(404, 'RESOURCE_NOT_FOUND');
      }
      const body = JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
      const updated = updateOffer(state, offer, body);
      return json({ data: dealerOfferView(updated, state) });
    },
    'POST /companies/:id/offers/:offerId/confirm': ({ path }) => {
      const parts = path.split('/');
      const offer = findOffer(state, parts[2] ?? '', parts[4] ?? '');
      if (offer === undefined) {
        return errorReply(404, 'RESOURCE_NOT_FOUND');
      }
      const updated = updateOffer(state, offer, {});
      const confirmed: SharedOffer = {
        ...updated,
        lastConfirmedAt: '2026-12-23T10:00:00.000Z',
        freshness: 'fresh',
      };
      state.offers[state.offers.findIndex((item) => item.id === offer.id)] = confirmed;
      return json({ data: dealerOfferView(confirmed, state) }, 201);
    },
    'POST /companies/:id/offers/:offerId/archive': ({ path }) => {
      const parts = path.split('/');
      const offer = findOffer(state, parts[2] ?? '', parts[4] ?? '');
      if (offer === undefined) {
        return errorReply(404, 'RESOURCE_NOT_FOUND');
      }
      const archived: SharedOffer = {
        ...offer,
        status: 'archived',
        updatedAt: '2026-12-24T10:00:00.000Z',
      };
      state.offers[state.offers.findIndex((item) => item.id === offer.id)] = archived;
      return json({ data: dealerOfferView(archived, state) }, 201);
    },
    'GET /companies/:id/search': ({ url }) => {
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
      const eligible = state.offers.filter((offer) => isStoreEligible(offer, state));
      const dealerCount = new Set(eligible.map((offer) => offer.companyId)).size;
      const matches =
        q === '' ||
        FIXTURE_PRODUCT.name.toLowerCase().includes(q) ||
        FIXTURE_PRODUCT.nameRu.toLowerCase().includes(q);
      if (!matches || dealerCount === 0) {
        return json(pageEnvelope([]));
      }
      const normalizedAmounts = eligible.map(
        (offer) => Number(expectedNormalized(offer).amount),
      );
      const lowest = Math.min(...normalizedAmounts);
      const product = searchProduct({
        dealerCount,
        lowestNormalizedPrice: {
          amount: lowest.toFixed(2),
          currency: 'UZS',
          basis: 'per_liter',
        },
        mostRecentOfferConfirmation: eligible[0]?.lastConfirmedAt ?? MOCK_NOW,
      });
      return json(pageEnvelope([product]));
    },
    'GET /companies/:id/products/:productId/offers': ({ url }) => {
      // URL pathname is /api/v1/companies/:id/products/:productId/offers.
      const productId = url.pathname.split('/')[6];
      const eligible = state.offers.filter(
        (offer) => offer.productId === productId && isStoreEligible(offer, state),
      );
      const offers = eligible.map((offer) => storeOffer(offer, state));
      return json(
        productOffersResponse({
          offers,
          total: offers.length,
          product: {
            id: FIXTURE_PRODUCT.id,
            name: FIXTURE_PRODUCT.name,
            nameUz: FIXTURE_PRODUCT.nameUz,
            nameRu: FIXTURE_PRODUCT.nameRu,
            dimension: FIXTURE_PRODUCT.dimension,
            baseUnit: FIXTURE_PRODUCT.baseUnit,
            baseQuantity: FIXTURE_PRODUCT.baseQuantity,
          },
        }),
      );
    },
    'POST /companies/:id/offers/:offerId/contact': ({ path, request }) => {
      const parts = path.split('/');
      const companyId = parts[2] ?? '';
      const offerId = parts[4] ?? '';
      const offer = state.offers.find((item) => item.id === offerId);
      if (
        offer === undefined ||
        !isStoreEligible(offer, state) ||
        offer.availabilityStatus !== 'in_stock'
      ) {
        return errorReply(404, 'RESOURCE_NOT_FOUND');
      }
      const body = JSON.parse(request.postData() ?? '{}') as { channel?: string };
      const channel = body.channel === 'telegram' ? 'telegram' : 'phone';
      if (channel === 'telegram') {
        return errorReply(422, 'CONTACT_CHANNEL_UNAVAILABLE');
      }
      const destination = '+998900000002';
      state.contacts.push({ companyId, offerId, channel, destination });
      return json(
        { data: contactInitiation({ offerId, channel, destination }) },
        201,
      );
    },
  };
}

export async function installSharedPage(
  page: Page,
  state: SharedDealerStoreState,
): Promise<MockApi> {
  return installMockApi(page, {
    companies: state.companies,
    handlers: sharedHandlers(state),
  });
}

/** Create an authenticated Store page that shows the fixture product search. */
export async function searchStoreProduct(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Mahsulot qidirish' }).click();
  await page.waitForURL(/\/search/);
  await page.getByPlaceholder('Nomi yoki shtrix-kod').fill('Coca');
  await page.getByRole('button', { name: 'Qidirish' }).click();
  const card = page.locator('.search-product-card').filter({ hasText: 'Coca-Cola 1.5 L' });
  await card.waitFor();
  await card.click();
  await page.waitForURL(new RegExp(`/products/${MOCK_PRODUCT_ID}`));
}

export function offerCard(page: Page, dealerName: string) {
  return page.locator('.offer-comparison-card').filter({ hasText: dealerName });
}

export { MOCK_STORE_ID, MOCK_DEALER_ID, MOCK_DEALER_B_ID, MOCK_PRODUCT_ID };
