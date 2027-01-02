import type { Page, Request, Route } from '@playwright/test';

export const MOCK_STORE_ID = '10000000-0000-4000-8000-000000000001';
export const MOCK_DEALER_ID = '10000000-0000-4000-8000-000000000002';
export const MOCK_DEALER_B_ID = '10000000-0000-4000-8000-000000000003';
export const MOCK_PRODUCT_ID = '20000000-0000-4000-8000-000000000001';
export const MOCK_OFFER_A_ID = '30000000-0000-4000-8000-000000000001';
export const MOCK_OFFER_B_ID = '30000000-0000-4000-8000-000000000002';
export const MOCK_REGION_ID = '99999999-9999-4999-8999-999999999999';
export const MOCK_ADMIN_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const MOCK_NOW = '2026-12-23T10:00:00.000Z';

export interface MockReply {
  readonly status?: number;
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
  readonly abort?: boolean;
  readonly delayMs?: number;
}

export interface MockRequestContext {
  readonly method: string;
  readonly path: string;
  readonly url: URL;
  readonly request: Request;
}

export type MockHandler = (context: MockRequestContext) => MockReply | Promise<MockReply>;

export interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly headers: Record<string, string>;
  readonly body: string | null;
}

export interface MockApi {
  readonly requests: RecordedRequest[];
  setHandler(key: string, handler: MockHandler | undefined): void;
  setCompanies(companies: readonly unknown[]): void;
  setOffers(offers: readonly unknown[]): void;
}

export interface MockApiConfig {
  readonly companies?: readonly unknown[];
  readonly handlers?: Readonly<Record<string, MockHandler>>;
}

const CORS_HEADERS: Record<string, string> = {
  'content-type': 'application/json',
  'cache-control': 'no-store',
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'access-control-allow-headers': 'Authorization, Content-Type, Accept, X-Request-ID',
  'access-control-expose-headers': 'Retry-After, X-Request-ID',
};

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): MockReply {
  return { status, body: data, headers };
}

export function errorReply(
  status: number,
  code: string,
  message = 'Request failed.',
  headers: Record<string, string> = {},
): MockReply {
  return {
    status,
    body: {
      error: {
        code,
        message,
        requestId: 'req_mock',
        timestamp: MOCK_NOW,
      },
    },
    headers,
  };
}

export function pageEnvelope<T>(
  data: readonly T[],
  meta: { page?: number; limit?: number; total?: number; totalPages?: number } = {},
) {
  const total = meta.total ?? data.length;
  const limit = meta.limit ?? 20;
  return {
    data,
    meta: {
      page: meta.page ?? 1,
      limit,
      total,
      totalPages: meta.totalPages ?? (total === 0 ? 0 : Math.ceil(total / limit)),
    },
  };
}

export function adminProfile(permissions: readonly string[]) {
  return { id: MOCK_ADMIN_USER_ID, permissions };
}

export function company(overrides: Record<string, unknown> = {}) {
  return {
    id: MOCK_STORE_ID,
    type: 'store',
    name: 'Store Co',
    stir: null,
    legalAddress: null,
    regionId: MOCK_REGION_ID,
    districtId: null,
    logoUrl: null,
    description: null,
    status: 'verified',
    verifiedAt: null,
    verifiedBy: null,
    suspendedAt: null,
    suspendedReason: null,
    primaryUserId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    createdAt: MOCK_NOW,
    updatedAt: MOCK_NOW,
    deletedAt: null,
    ...overrides,
  };
}

export function storeCompany(overrides: Record<string, unknown> = {}) {
  return company({ id: MOCK_STORE_ID, type: 'store', name: 'Store Co', ...overrides });
}

export function dealerCompany(overrides: Record<string, unknown> = {}) {
  return company({
    id: MOCK_DEALER_ID,
    type: 'dealer',
    name: 'Dealer Co',
    stir: '123456789',
    primaryUserId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    ...overrides,
  });
}

export function searchProduct(overrides: Record<string, unknown> = {}) {
  return {
    id: MOCK_PRODUCT_ID,
    name: 'Coca-Cola 1.5 L',
    nameUz: 'Coca-Cola 1.5 L',
    nameRu: 'Кока-Кола 1,5 л',
    brand: 'Coca-Cola',
    category: 'Ichimliklar',
    dimension: 'volume',
    baseUnit: 'milliliter',
    baseQuantity: '1500.000',
    barcode: null,
    packagingType: null,
    dealerCount: 2,
    comparisonBasis: 'per_liter',
    lowestNormalizedPrice: {
      amount: '8333.33',
      currency: 'UZS',
      basis: 'per_liter',
    },
    mostRecentOfferConfirmation: MOCK_NOW,
    ...overrides,
  };
}

export function productView(overrides: Record<string, unknown> = {}) {
  return {
    id: MOCK_PRODUCT_ID,
    name: 'Coca-Cola 1.5 L',
    nameUz: 'Coca-Cola 1.5 L',
    nameRu: 'Кока-Кола 1,5 л',
    brand: 'Coca-Cola',
    category: 'Ichimliklar',
    dimension: 'volume',
    baseUnit: 'milliliter',
    baseQuantity: '1500.000',
    barcode: null,
    packagingType: null,
    description: null,
    createdAt: MOCK_NOW,
    updatedAt: MOCK_NOW,
    ...overrides,
  };
}

export function productOffersResponse(overrides: {
  readonly offers?: readonly unknown[];
  readonly product?: Record<string, unknown>;
  readonly total?: number;
} = {}) {
  const offers = overrides.offers ?? [comparisonOffer(), comparisonOffer({
    id: MOCK_OFFER_B_ID,
    dealer: { companyId: MOCK_DEALER_B_ID, name: 'Second Dealer', logoUrl: null },
    price: { amount: '14000.00', currency: 'UZS', sellingUnit: 'piece', packQuantity: null },
    normalizedPrice: { amount: '9333.33', currency: 'UZS', basis: 'per_liter' },
    contactChannels: { phone: false, telegram: true },
    minOrderQty: 1,
  })];
  const total = overrides.total ?? offers.length;
  return {
    data: {
      product: {
        id: MOCK_PRODUCT_ID,
        name: 'Coca-Cola 1.5 L',
        nameUz: 'Coca-Cola 1.5 L',
        nameRu: 'Кока-Кола 1,5 л',
        brand: 'Coca-Cola',
        category: 'Ichimliklar',
        dimension: 'volume',
        baseUnit: 'milliliter',
        baseQuantity: '1500.000',
        barcode: null,
        packagingType: null,
        ...overrides.product,
      },
      comparisonBasis: 'per_liter',
      offers,
    },
    meta: { page: 1, limit: 20, total, totalPages: total === 0 ? 0 : 1 },
  };
}

export function comparisonOffer(overrides: Record<string, unknown> = {}) {
  const dealer = (overrides['dealer'] as Record<string, unknown> | undefined) ?? {
    companyId: MOCK_DEALER_ID,
    name: 'Dealer Co',
    logoUrl: null,
  };
  const price = (overrides['price'] as Record<string, unknown> | undefined) ?? {
    amount: '12500.00',
    currency: 'UZS',
    sellingUnit: 'box',
    packQuantity: 6,
  };
  const normalizedPrice = (overrides['normalizedPrice'] as Record<string, unknown> | undefined) ?? {
    amount: '8333.33',
    currency: 'UZS',
    basis: 'per_liter',
  };
  return {
    id: MOCK_OFFER_A_ID,
    minOrderQty: 2,
    availabilityStatus: 'in_stock',
    freshness: 'fresh',
    lastConfirmedAt: MOCK_NOW,
    priceValidUntil: null,
    ...overrides,
    dealer,
    price,
    normalizedPrice,
    contactChannels: overrides['contactChannels'] ?? { phone: true, telegram: false },
  };
}

export function dealerOfferView(overrides: Record<string, unknown> = {}) {
  return {
    id: MOCK_OFFER_A_ID,
    companyId: MOCK_DEALER_ID,
    productId: MOCK_PRODUCT_ID,
    productName: 'Coca-Cola 1.5 L',
    productDimension: 'volume',
    productBaseUnit: 'milliliter',
    productBaseQuantity: '1500.000',
    price: '12500.00',
    currency: 'UZS',
    sellingUnit: 'box',
    packQuantity: 6,
    minOrderQty: 2,
    availabilityStatus: 'in_stock',
    priceValidUntil: null,
    lastConfirmedAt: MOCK_NOW,
    status: 'active',
    freshness: 'fresh',
    normalizedPrice: '8333.33',
    normalizedPriceBasis: 'per_liter',
    createdAt: MOCK_NOW,
    updatedAt: MOCK_NOW,
    ...overrides,
  };
}

export function contactInitiation(overrides: Record<string, unknown> = {}) {
  return {
    id: '40000000-0000-4000-8000-000000000001',
    offerId: MOCK_OFFER_A_ID,
    channel: 'phone',
    destination: '+998900000002',
    occurredAt: MOCK_NOW,
    ...overrides,
  };
}

function compileKey(key: string): { method: string; pattern: RegExp } {
  const [method, path] = key.split(' ');
  if (method === undefined || path === undefined) {
    throw new Error(`Invalid mock handler key: ${key}`);
  }
  const escaped = path
    .split('/')
    .map((segment) =>
      segment.startsWith(':') ? '[^/]+' : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    )
    .join('/');
  return { method: method.toUpperCase(), pattern: new RegExp(`^${escaped}$`) };
}

function defaultHandlers(getState: () => { companies: unknown[]; offers: unknown[] }): Record<string, MockHandler> {
  return {
    'POST /auth/otp/request': () => json({ data: { expiresIn: 300 } }),
    'POST /auth/otp/verify': () => json({ data: { grant: 'mock-grant', expiresIn: 120 } }),
    'POST /auth/complete': () =>
      json({
        data: {
          accessToken: 'mock-access-token',
          refreshToken: 'mock-refresh-token',
          tokenType: 'Bearer',
          expiresIn: 3600,
        },
      }),
    'POST /auth/telegram/challenges': () =>
      json({ data: { challengeId: 'tg-ch-1', expiresIn: 300, botDeepLink: 'https://t.me/xdealer_bot?start=auth_tg-ch-1' } }),
    'GET /auth/telegram/challenges/:id/status': () =>
      json({ data: { status: 'verified', expiresIn: 290 } }),
    'POST /auth/telegram/complete': () =>
      json({
        data: {
          accessToken: 'mock-access-token',
          refreshToken: 'mock-refresh-token',
          tokenType: 'Bearer',
          expiresIn: 3600,
        },
      }),
    'POST /auth/logout': () => ({ status: 204 }),
    'GET /auth/me': () => json({ data: adminProfile([]) }),
    'POST /auth/refresh': () =>
      errorReply(401, 'AUTH_INVALID_TOKEN', 'Authentication is required.'),
    'GET /companies': () => json(pageEnvelope(getState().companies)),
    'GET /admin/companies': ({ url }) => {
      const q = url.searchParams.get('q')?.toLowerCase();
      const status = url.searchParams.get('status') ?? undefined;
      const page = Number(url.searchParams.get('page') ?? '1');
      const limit = Number(url.searchParams.get('limit') ?? '20');
      const sortBy = url.searchParams.get('sortBy') ?? 'createdAt';
      const sortOrder = url.searchParams.get('sortOrder') ?? 'desc';
      let items = getState().companies.filter(
        (item) => typeof item === 'object' && item !== null && (item as Record<string, unknown>)['type'] === 'dealer',
      ) as Record<string, unknown>[];
      if (q) {
        items = items.filter((item) => String(item['name'] ?? '').toLowerCase().includes(q));
      }
      if (status) {
        items = items.filter((item) => item['status'] === status);
      }
      items = [...items].sort((a, b) => {
        const av = a[sortBy];
        const bv = b[sortBy];
        const cmp = String(av ?? '').localeCompare(String(bv ?? ''));
        return sortOrder === 'asc' ? cmp : -cmp;
      });
      const total = items.length;
      const start = (page - 1) * limit;
      const paged = items.slice(start, start + limit);
      return json(pageEnvelope(paged, { page, limit, total }));
    },
    'GET /companies/:id': ({ path }) => {
      const id = path.split('/')[2];
      const found = getState().companies.find(
        (item) => typeof item === 'object' && item !== null && (item as Record<string, unknown>)['id'] === id,
      );
      return found === undefined ? errorReply(404, 'RESOURCE_NOT_FOUND') : json({ data: found });
    },
    'GET /companies/:id/search': () => json(pageEnvelope([])),
    'GET /companies/:id/products/:productId/offers': () =>
      errorReply(404, 'RESOURCE_NOT_FOUND'),
    'GET /products': () => json(pageEnvelope([productView()])),
    'GET /companies/:id/offers': ({ path }) => {
      const companyId = path.split('/')[2];
      const items = getState().offers.filter(
        (item) =>
          typeof item === 'object' &&
          item !== null &&
          (item as Record<string, unknown>)['companyId'] === companyId,
      );
      return json(pageEnvelope(items));
    },
    'GET /companies/:id/offers/:offerId': ({ path }) => {
      const companyId = path.split('/')[2];
      const offerId = path.split('/')[4];
      const found = getState().offers.find(
        (item) =>
          typeof item === 'object' &&
          item !== null &&
          (item as Record<string, unknown>)['id'] === offerId &&
          (item as Record<string, unknown>)['companyId'] === companyId,
      );
      return found === undefined ? errorReply(404, 'RESOURCE_NOT_FOUND') : json({ data: found });
    },
    'POST /companies/:id/offers': ({ path, request }) => {
      const companyId = path.split('/')[2];
      const body = JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
      const product = productView();
      const created = dealerOfferView({
        id: crypto.randomUUID(),
        companyId,
        productId: body['productId'],
        productName: product.name,
        price: body['price'],
        sellingUnit: body['sellingUnit'],
        packQuantity: body['packQuantity'] ?? null,
        minOrderQty: body['minOrderQty'],
        availabilityStatus: body['availabilityStatus'],
        priceValidUntil: body['priceValidUntil'] ?? null,
        status: 'active',
        freshness: 'fresh',
        lastConfirmedAt: MOCK_NOW,
      });
      (getState().offers as unknown[]).push(created);
      return json({ data: created }, 201);
    },
    'PATCH /companies/:id/offers/:offerId': ({ path, request }) => {
      const companyId = path.split('/')[2];
      const offerId = path.split('/')[4];
      const offers = getState().offers as unknown[];
      const index = offers.findIndex(
        (item) =>
          typeof item === 'object' &&
          item !== null &&
          (item as Record<string, unknown>)['id'] === offerId &&
          (item as Record<string, unknown>)['companyId'] === companyId,
      );
      if (index < 0) {
        return errorReply(404, 'RESOURCE_NOT_FOUND');
      }
      const body = JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
      const updated = { ...(offers[index] as Record<string, unknown>), ...body, updatedAt: MOCK_NOW };
      offers[index] = updated;
      return json({ data: updated });
    },
    'POST /companies/:id/offers/:offerId/confirm': ({ path }) => {
      const companyId = path.split('/')[2];
      const offerId = path.split('/')[4];
      const offers = getState().offers as unknown[];
      const index = offers.findIndex(
        (item) =>
          typeof item === 'object' &&
          item !== null &&
          (item as Record<string, unknown>)['id'] === offerId &&
          (item as Record<string, unknown>)['companyId'] === companyId,
      );
      if (index < 0) {
        return errorReply(404, 'RESOURCE_NOT_FOUND');
      }
      const updated = {
        ...(offers[index] as Record<string, unknown>),
        lastConfirmedAt: MOCK_NOW,
        freshness: 'fresh',
        updatedAt: MOCK_NOW,
      };
      offers[index] = updated;
      return json({ data: updated }, 201);
    },
    'POST /companies/:id/offers/:offerId/archive': ({ path }) => {
      const companyId = path.split('/')[2];
      const offerId = path.split('/')[4];
      const offers = getState().offers as unknown[];
      const index = offers.findIndex(
        (item) =>
          typeof item === 'object' &&
          item !== null &&
          (item as Record<string, unknown>)['id'] === offerId &&
          (item as Record<string, unknown>)['companyId'] === companyId,
      );
      if (index < 0) {
        return errorReply(404, 'RESOURCE_NOT_FOUND');
      }
      const updated = {
        ...(offers[index] as Record<string, unknown>),
        status: 'archived',
        updatedAt: MOCK_NOW,
      };
      offers[index] = updated;
      return json({ data: updated }, 201);
    },
    'POST /companies/:id/offers/:offerId/contact': ({ path, request }) => {
      const offerId = path.split('/')[4];
      const body = JSON.parse(request.postData() ?? '{}') as { channel?: string };
      return json(
        {
          data: contactInitiation({
            offerId,
            channel: body.channel ?? 'phone',
            destination: body.channel === 'telegram' ? 'dealer_contact' : '+998900000002',
          }),
        },
        201,
      );
    },
  };
}

/**
 * Install a deterministic in-browser API mock. All requests to `/api/v1/**`
 * are fulfilled locally; no real API or database is used.
 */
export async function installMockApi(
  page: Page,
  config: MockApiConfig = {},
): Promise<MockApi> {
  const state: { companies: unknown[]; offers: unknown[] } = {
    companies: [...(config.companies ?? [storeCompany(), dealerCompany()])] as unknown[],
    offers: [dealerOfferView()],
  };
  const requests: RecordedRequest[] = [];
  const handlers = new Map<string, { method: string; pattern: RegExp; handler: MockHandler }>();
  const addHandler = (key: string, handler: MockHandler): void => {
    const compiled = compileKey(key);
    handlers.set(key, { ...compiled, handler });
  };
  const defaults = defaultHandlers(() => state);
  for (const [key, handler] of Object.entries(defaults)) {
    addHandler(key, handler);
  }
  for (const [key, handler] of Object.entries(config.handlers ?? {})) {
    addHandler(key, handler);
  }

  const handleRoute = async (route: Route): Promise<void> => {
    const request = route.request();
    const method = request.method().toUpperCase();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/v1/, '') || '/';
    requests.push({
      method,
      path: `${path}${url.search}`,
      headers: request.headers(),
      body: request.postData(),
    });

    if (method === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
          'access-control-allow-headers': 'Authorization, Content-Type, Accept, X-Request-ID',
          'access-control-max-age': '600',
        },
        body: '',
      });
      return;
    }

    let matched: MockHandler | undefined;
    for (const entry of handlers.values()) {
      if (entry.method === method && entry.pattern.test(path)) {
        matched = entry.handler;
        break;
      }
    }
    if (matched === undefined) {
      await route.fulfill({
        status: 404,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          error: { code: 'RESOURCE_NOT_FOUND', message: 'Resource not found.' },
        }),
      });
      return;
    }

    const reply = await matched({ method, path, url, request });
    if (reply.delayMs !== undefined && reply.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, reply.delayMs));
    }
    if (reply.abort === true) {
      await route.abort('failed');
      return;
    }
    const status = reply.status ?? 200;
    const headers: Record<string, string> = { ...CORS_HEADERS, ...(reply.headers ?? {}) };
    const body =
      status === 204 || reply.body === undefined
        ? ''
        : typeof reply.body === 'string'
          ? reply.body
          : JSON.stringify(reply.body);
    await route.fulfill({ status, headers, body });
  };

  await page.route('**/api/v1/**', handleRoute);

  return {
    requests,
    setHandler(key: string, handler: MockHandler | undefined): void {
      if (handler === undefined) {
        handlers.delete(key);
        return;
      }
      addHandler(key, handler);
    },
    setCompanies(companies: readonly unknown[]): void {
      state.companies = [...companies] as unknown[];
    },
    setOffers(offers: readonly unknown[]): void {
      state.offers = [...offers] as unknown[];
    },
  };
}

/**
 * Log in through the real UI using mocked auth endpoints.
 */
export async function loginMocked(
  page: Page,
  phone = '+998901234567',
  options: { readonly returnTo?: string | undefined } = {},
): Promise<void> {
  const loginPath =
    options.returnTo === undefined
      ? '/login'
      : `/login?returnTo=${encodeURIComponent(options.returnTo)}`;
  await page.goto(loginPath);
  await page.locator('input[type="tel"]').fill(phone);
  await page.locator('form button[type="submit"]').click();
  await page.locator('.otp-digit').first().pressSequentially('123456', { delay: 10 });
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname !== '/login');
}
