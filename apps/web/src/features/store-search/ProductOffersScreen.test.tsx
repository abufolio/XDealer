import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApiClient } from '../../lib/api/client';
import { sessionStore } from '../../lib/api/session';
import type {
  StoreOfferComparisonView,
  StoreProductOffersData,
  StoreProductPublicView,
} from '../../lib/api/store-search';
import { clearLogoutFailure, clearLogoutIntent } from '../../lib/auth/session-intent';
import { LOCALE_STORAGE_KEY } from '../../lib/locale/types';
import { getDictionary } from '../../messages';
import { LocaleProvider } from '../../providers/LocaleProvider';
import { SessionProvider } from '../../providers/SessionProvider';
import {
  createMockFetch,
  deferred,
  errorResponse,
  jsonResponse,
  type RecordedCall,
} from '../../test/http';
import { ProductOffersScreen } from './ProductOffersScreen';

const nav = vi.hoisted(() => {
  let current = '';
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of [...listeners]) listener();
  };
  const setUrl = (url: string) => {
    current = url;
    emit();
  };
  return {
    push: vi.fn((url: string) => setUrl(url)),
    replace: vi.fn((url: string) => setUrl(url)),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => current,
    reset: (url = '/store/company-1/products/product-1') => {
      current = url;
      emit();
    },
    navigate: (url: string) => setUrl(url),
  };
});

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  useSearchParams: () => {
    const full = useSyncExternalStore(nav.subscribe, nav.getSnapshot, nav.getSnapshot);
    const index = full.indexOf('?');
    return new URLSearchParams(index === -1 ? '' : full.slice(index + 1));
  },
}));

const uz = getDictionary('uz');
const ru = getDictionary('ru');

function makeProduct(overrides: Partial<StoreProductPublicView> = {}): StoreProductPublicView {
  return {
    id: 'product-1',
    name: 'Coca-Cola 1.5 L',
    nameUz: 'Coca-Cola 1.5 L',
    nameRu: 'Кока-Кола 1,5 л',
    brand: 'Coca-Cola',
    category: 'Ichimliklar',
    dimension: 'volume',
    baseUnit: 'milliliter',
    baseQuantity: '1500.000',
    barcode: '4780000000001',
    packagingType: 'bottle',
    ...overrides,
  };
}

function makeOffer(overrides: Partial<StoreOfferComparisonView> = {}): StoreOfferComparisonView {
  return {
    id: 'offer-1',
    dealer: { companyId: 'dealer-1', name: 'Diler A', logoUrl: null },
    price: { amount: '12500.00', currency: 'UZS', sellingUnit: 'box', packQuantity: 6 },
    normalizedPrice: { amount: '2083.333333', currency: 'UZS', basis: 'per_liter' },
    minOrderQty: 2,
    availabilityStatus: 'in_stock',
    freshness: 'fresh',
    lastConfirmedAt: '2026-12-20T09:30:00.000Z',
    priceValidUntil: '2026-12-31',
    contactChannels: { phone: true, telegram: false },
    ...overrides,
  };
}

function offersResponse(
  offers: StoreOfferComparisonView[],
  options: {
    product?: StoreProductPublicView;
    basis?: string;
    page?: number;
    total?: number;
    totalPages?: number;
  } = {},
) {
  const data: StoreProductOffersData = {
    product: options.product ?? makeProduct(),
    comparisonBasis: options.basis ?? 'per_liter',
    offers,
  };
  const total = options.total ?? offers.length;
  return jsonResponse({
    data,
    meta: {
      page: options.page ?? 1,
      limit: 20,
      total,
      totalPages: options.totalPages ?? (total === 0 ? 0 : Math.ceil(total / 20)),
    },
  });
}

function makeClient(
  handler: (call: RecordedCall, index: number) => Response | Promise<Response>,
) {
  const mock = createMockFetch(handler);
  const client = createApiClient({
    baseUrl: '/api/v1',
    session: sessionStore,
    fetchImpl: mock.fetchImpl,
  });
  return { client, calls: mock.calls };
}

function renderOffers(
  client: ReturnType<typeof makeClient>['client'],
  companyId = 'company-1',
  productId = 'product-1',
) {
  const view = render(
    <LocaleProvider>
      <SessionProvider>
        <ProductOffersScreen client={client} companyId={companyId} productId={productId} />
      </SessionProvider>
    </LocaleProvider>,
  );
  return {
    ...view,
    rerenderOffers: (nextCompanyId: string) =>
      view.rerender(
        <LocaleProvider>
          <SessionProvider>
            <ProductOffersScreen
              client={client}
              companyId={nextCompanyId}
              productId={productId}
            />
          </SessionProvider>
        </LocaleProvider>,
      ),
  };
}

function establish() {
  sessionStore.establish({ accessToken: 'access-offers-1', refreshToken: 'refresh-1', expiresIn: 900 });
}

function queryOf(call: RecordedCall): URLSearchParams {
  const question = call.url.indexOf('?');
  return new URLSearchParams(question === -1 ? '' : call.url.slice(question + 1));
}

function dealerHeadings(): string[] {
  return screen
    .getAllByRole('heading', { level: 3 })
    .map((heading) => heading.textContent ?? '');
}

beforeEach(() => {
  nav.reset('/store/company-1/products/product-1');
  nav.push.mockClear();
  nav.replace.mockClear();
});

afterEach(() => {
  sessionStore.clear();
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearLogoutIntent();
  clearLogoutFailure();
});

describe('product offer comparison', () => {
  it('renders the product identity and offer fields with exact prices', async () => {
    establish();
    const offers = [
      makeOffer(),
      makeOffer({
        id: 'offer-2',
        dealer: { companyId: 'dealer-2', name: 'Diler B', logoUrl: 'https://cdn.example.test/b.png' },
        price: { amount: '13000.50', currency: 'UZS', sellingUnit: 'piece', packQuantity: null },
        normalizedPrice: { amount: '2083.333333', currency: 'UZS', basis: 'per_liter' },
        minOrderQty: 5,
        freshness: 'update_recommended',
        contactChannels: { phone: false, telegram: true },
      }),
    ];
    const { client, calls } = makeClient(() => offersResponse(offers));
    const { container } = renderOffers(client);

    expect(await screen.findByText('Diler A')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Coca-Cola 1.5 L' })).toBeInTheDocument();
    expect(screen.getByText('Кока-Кола 1,5 л')).toBeInTheDocument();
    expect(screen.getByText('Coca-Cola')).toBeInTheDocument();
    expect(screen.getByText('Ichimliklar')).toBeInTheDocument();
    expect(screen.getByText(/Hajm · 1 500 millilitr/)).toBeInTheDocument();
    expect(screen.getAllByText('1 litr uchun').length).toBeGreaterThan(0);

    expect(screen.getAllByText('12 500,00 UZS').length).toBeGreaterThan(0);
    expect(screen.getAllByText('2 083,333333 UZS').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Qutidagi miqdor: 6/).length).toBeGreaterThan(0);
    expect(screen.getByText('13 000,50 UZS')).toBeInTheDocument();
    expect(screen.getByText('Diler B')).toBeInTheDocument();
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://cdn.example.test/b.png');

    expect(screen.getAllByText(uz.offers.freshnessFresh).length).toBeGreaterThan(0);
    expect(screen.getAllByText(uz.offers.freshnessUpdateRecommended).length).toBeGreaterThan(0);
    expect(screen.getAllByText(uz.offers.inStock).length).toBeGreaterThan(0);
    expect(screen.getAllByText(uz.offers.contactPhoneAvailable).length).toBeGreaterThan(0);
    expect(screen.getAllByText(uz.offers.contactTelegramAvailable).length).toBeGreaterThan(0);

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url.split('?')[0]).toBe(
      '/api/v1/companies/company-1/products/product-1/offers',
    );
    const params = queryOf(calls[0]!);
    expect(params.get('page')).toBe('1');
    expect(params.get('limit')).toBe('20');
    expect(params.get('sort')).toBe('price_asc');
    expect(calls[0]!.headers.get('authorization')).toBe('Bearer access-offers-1');
    expect(calls[0]!.headers.get('x-company-id')).toBeNull();
  });

  it('shows different comparison bases distinctly and preserves server order without local minimum calculation', async () => {
    establish();
    const offers = [
      makeOffer({
        id: 'mass',
        dealer: { companyId: 'd1', name: 'Massa Diler', logoUrl: null },
        normalizedPrice: { amount: '1500.000000', currency: 'UZS', basis: 'per_kg' },
      }),
      makeOffer({
        id: 'piece',
        dealer: { companyId: 'd2', name: 'Dona Diler', logoUrl: null },
        normalizedPrice: { amount: '250.000000', currency: 'UZS', basis: 'per_piece' },
      }),
    ];
    const { client } = makeClient(() => offersResponse(offers, { basis: 'per_kg' }));
    renderOffers(client);

    expect(await screen.findByText('Massa Diler')).toBeInTheDocument();
    expect(screen.getAllByText('1 kg uchun').length).toBeGreaterThan(0);
    expect(screen.getAllByText('1 dona uchun').length).toBeGreaterThan(0);
    expect(screen.getAllByText('1 500 UZS').length).toBeGreaterThan(0);
    expect(screen.getAllByText('250 UZS').length).toBeGreaterThan(0);
    expect(dealerHeadings()).toEqual(['Massa Diler', 'Dona Diler']);
    // No local "lowest price" marker is computed in the browser.
    expect(screen.queryByText(uz.storeSearch.lowestPrice)).not.toBeInTheDocument();
  });

  it('uses the API sort order and updates the URL and request when sorting changes', async () => {
    establish();
    const user = userEvent.setup();
    const asc = [
      makeOffer({ id: 'a', dealer: { companyId: 'da', name: 'Arzon Diler', logoUrl: null } }),
      makeOffer({ id: 'b', dealer: { companyId: 'db', name: 'Qimmat Diler', logoUrl: null } }),
    ];
    const desc = [
      makeOffer({ id: 'b', dealer: { companyId: 'db', name: 'Qimmat Diler', logoUrl: null } }),
      makeOffer({ id: 'a', dealer: { companyId: 'da', name: 'Arzon Diler', logoUrl: null } }),
    ];
    const { client, calls } = makeClient((call) => {
      return queryOf(call).get('sort') === 'price_desc'
        ? offersResponse(desc)
        : offersResponse(asc);
    });
    renderOffers(client);
    expect(await screen.findByText('Arzon Diler')).toBeInTheDocument();
    expect(dealerHeadings()).toEqual(['Arzon Diler', 'Qimmat Diler']);

    await user.selectOptions(screen.getByLabelText(uz.storeSearch.offerSortLabel), 'price_desc');

    expect(nav.push).toHaveBeenCalledWith('/store/company-1/products/product-1?sort=price_desc');
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(queryOf(calls[1]!).get('sort')).toBe('price_desc');
    expect(queryOf(calls[1]!).get('page')).toBe('1');
    expect(await screen.findByText('Qimmat Diler')).toBeInTheDocument();
    expect(dealerHeadings()).toEqual(['Qimmat Diler', 'Arzon Diler']);
  });

  it('restores sort and page from the URL', async () => {
    establish();
    nav.reset('/store/company-1/products/product-1?sort=price_desc&page=2');
    const { client, calls } = makeClient(() =>
      offersResponse([makeOffer()], { page: 2, total: 45, totalPages: 3 }),
    );
    renderOffers(client);

    expect(await screen.findByText('Diler A')).toBeInTheDocument();
    expect(screen.getByLabelText(uz.storeSearch.offerSortLabel)).toHaveValue('price_desc');
    expect(screen.getByText('2 / 3')).toBeInTheDocument();
    const params = queryOf(calls[0]!);
    expect(params.get('sort')).toBe('price_desc');
    expect(params.get('page')).toBe('2');
    expect(params.get('limit')).toBe('20');
  });

  it('labels freshness states, keeps out-of-stock offers visible, and hides excluded offers', async () => {
    establish();
    const offers = [
      makeOffer({ id: 'fresh', dealer: { companyId: 'd1', name: 'Yangi Diler', logoUrl: null } }),
      makeOffer({
        id: 'update',
        dealer: { companyId: 'd2', name: 'Yangilash Diler', logoUrl: null },
        freshness: 'update_recommended',
      }),
      makeOffer({
        id: 'stale',
        dealer: { companyId: 'd3', name: 'Eskirgan Diler', logoUrl: null },
        freshness: 'stale',
      }),
      makeOffer({
        id: 'excluded',
        dealer: { companyId: 'd4', name: 'Chiqarilgan Diler', logoUrl: null },
        freshness: 'excluded' as unknown as StoreOfferComparisonView['freshness'],
      }),
      makeOffer({
        id: 'oos',
        dealer: { companyId: 'd5', name: 'Tugagan Diler', logoUrl: null },
        availabilityStatus: 'out_of_stock',
      }),
    ];
    const { client } = makeClient(() => offersResponse(offers));
    renderOffers(client);

    expect(await screen.findByText('Yangi Diler')).toBeInTheDocument();
    expect(screen.getAllByText(uz.offers.freshnessFresh).length).toBeGreaterThan(0);
    expect(screen.getAllByText(uz.offers.freshnessUpdateRecommended).length).toBeGreaterThan(0);
    expect(screen.getAllByText(uz.offers.freshnessStale).length).toBeGreaterThan(0);
    expect(screen.queryByText('Chiqarilgan Diler')).not.toBeInTheDocument();

    const outOfStockName = screen.getByText('Tugagan Diler');
    expect(screen.getAllByText(uz.offers.outOfStock).length).toBeGreaterThan(0);
    expect(outOfStockName.closest('article')).toHaveClass('is-out-of-stock');
    expect(screen.getByText('Yangi Diler').closest('article')).not.toHaveClass(
      'is-out-of-stock',
    );
  });

  it('handles missing optional product and offer values safely', async () => {
    establish();
    const product = makeProduct({
      nameRu: null,
      brand: null,
      category: null,
      barcode: null,
    });
    const offer = makeOffer({
      dealer: { companyId: 'd1', name: 'Minimal Diler', logoUrl: null },
      price: { amount: '9000.00', currency: 'UZS', sellingUnit: 'box', packQuantity: null },
      priceValidUntil: null,
      contactChannels: { phone: false, telegram: false },
    });
    const { client } = makeClient(() => offersResponse([offer], { product }));
    renderOffers(client);

    expect(await screen.findByText('Minimal Diler')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText(uz.storeSearch.notSpecified)).toBeInTheDocument();
    expect(screen.getByText(/Qutidagi miqdor: —/)).toBeInTheDocument();
    expect(screen.getByText(uz.offers.contactPhoneUnavailable)).toBeInTheDocument();
    expect(screen.getByText(uz.offers.contactTelegramUnavailable)).toBeInTheDocument();
    expect(screen.queryByText(uz.storeSearch.dimensionLabel, { exact: false })).not.toBeInTheDocument();
  });

  it('paginates offers using the URL', async () => {
    establish();
    const user = userEvent.setup();
    const { client, calls } = makeClient((call) => {
      if (queryOf(call).get('page') === '2') {
        return offersResponse(
          [makeOffer({ id: 'p2', dealer: { companyId: 'd2', name: 'Ikkinchi Sahifa', logoUrl: null } })],
          { page: 2, total: 45, totalPages: 3 },
        );
      }
      return offersResponse(
        [makeOffer({ id: 'p1', dealer: { companyId: 'd1', name: 'Birinchi Sahifa', logoUrl: null } })],
        { page: 1, total: 45, totalPages: 3 },
      );
    });
    renderOffers(client);
    expect(await screen.findByText('Birinchi Sahifa')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: new RegExp(uz.pagination.next) }));
    expect(nav.push).toHaveBeenCalledWith('/store/company-1/products/product-1?page=2');
    expect(await screen.findByText('Ikkinchi Sahifa')).toBeInTheDocument();
    expect(queryOf(calls[calls.length - 1]!).get('page')).toBe('2');
  });

  it('shows a no-offers empty state', async () => {
    establish();
    const { client } = makeClient(() => offersResponse([]));
    renderOffers(client);

    expect(await screen.findByText(uz.offers.emptyTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.offers.emptyDescription)).toBeInTheDocument();
    // Product identity is still visible.
    expect(screen.getByText('Coca-Cola 1.5 L')).toBeInTheDocument();
  });

  it('shows a controlled product unavailable state on 404 and returns to search', async () => {
    establish();
    const user = userEvent.setup();
    const { client, calls } = makeClient(() => errorResponse(404, 'RESOURCE_NOT_FOUND'));
    renderOffers(client);

    expect(await screen.findByText(uz.storeSearch.productNotFoundTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.storeSearch.productNotFoundDescription)).toBeInTheDocument();
    expect(screen.queryByText(/SERVER_DIAGNOSTIC/)).not.toBeInTheDocument();
    expect(calls).toHaveLength(1);

    await user.click(screen.getAllByRole('button', { name: uz.storeSearch.backToSearch })[0]!);
    expect(nav.push).toHaveBeenCalledWith('/store/company-1/search');
  });

  it('handles 403 access loss without silently switching company', async () => {
    establish();
    const user = userEvent.setup();
    const { client, calls } = makeClient(() => errorResponse(403, 'AUTH_FORBIDDEN'));
    renderOffers(client);

    expect(await screen.findByText(uz.storeSearch.accessDeniedTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.storeSearch.accessDeniedDescription)).toBeInTheDocument();
    expect(nav.push).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: uz.companies.chooseAnother }));
    expect(nav.push).toHaveBeenCalledWith('/select-company');
  });

  it('handles 422 missing store region', async () => {
    establish();
    const user = userEvent.setup();
    const { client } = makeClient(() => errorResponse(422, 'UNPROCESSABLE_ENTITY'));
    renderOffers(client);

    expect(await screen.findByText(uz.storeSearch.regionRequiredTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.storeSearch.regionRequiredDescription)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: uz.storeSearch.backToWorkspace }));
    expect(nav.push).toHaveBeenCalledWith('/store/company-1');
  });

  it('respects 429 Retry-After on offer requests', async () => {
    establish();
    const { client, calls } = makeClient(() =>
      errorResponse(429, 'RATE_LIMITED', { headers: { 'retry-after': '5' } }),
    );
    renderOffers(client);

    expect(await screen.findByText(uz.apiErrors.rateLimited)).toBeInTheDocument();
    expect(
      screen.getByText(/Iltimos, \d+ soniyadan keyin qayta urinib ko‘ring/),
    ).toBeInTheDocument();
    expect(calls).toHaveLength(1);
  });

  it('shows contact channel availability without exposing destinations or calling the Contact API', async () => {
    establish();
    const offer = makeOffer({
      dealer: { companyId: 'd1', name: 'Aloqa Diler', logoUrl: null },
      contactChannels: { phone: true, telegram: false },
    });
    const { client, calls } = makeClient(() => offersResponse([offer]));
    renderOffers(client);

    expect(await screen.findByText('Aloqa Diler')).toBeInTheDocument();
    expect(screen.getByText(uz.offers.contactPhoneAvailable)).toBeInTheDocument();
    expect(screen.getByText(uz.offers.contactTelegramUnavailable)).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('+998');
    expect(document.body.innerHTML).not.toContain('t.me/');
    expect(document.body.innerHTML).not.toContain('@');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).not.toContain('/contact');
  });

  it('ignores a stale response after the company id changes', async () => {
    establish();
    const first = deferred<Response>();
    const second = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      if (call.url.includes('/companies/company-2/')) {
        return second.promise;
      }
      return first.promise;
    });
    const view = renderOffers(client, 'company-1');
    await waitFor(() => expect(calls).toHaveLength(1));

    view.rerenderOffers('company-2');
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[0]!.signal?.aborted).toBe(true);
    expect(calls[1]!.url.split('?')[0]).toBe(
      '/api/v1/companies/company-2/products/product-1/offers',
    );

    second.resolve(
      offersResponse(
        [makeOffer({ dealer: { companyId: 'd2', name: 'Yangi Kompaniya Dileri', logoUrl: null } })],
        { product: makeProduct({ id: 'product-2', name: 'Yangi Mahsulot', nameRu: null }) },
      ),
    );
    expect(await screen.findByText('Yangi Mahsulot')).toBeInTheDocument();
    expect(screen.getByText('Yangi Kompaniya Dileri')).toBeInTheDocument();

    first.resolve(
      offersResponse(
        [makeOffer({ dealer: { companyId: 'd1', name: 'Eski Kompaniya Dileri', logoUrl: null } })],
        { product: makeProduct({ id: 'product-1', name: 'Eski Mahsulot', nameRu: null }) },
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText('Eski Mahsulot')).not.toBeInTheDocument();
    expect(screen.queryByText('Eski Kompaniya Dileri')).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('access-offers-1');
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    for (const call of calls) {
      expect(call.headers.get('x-company-id')).toBeNull();
    }
  });

  it('uses Russian localization and formatting when Russian is selected', async () => {
    establish();
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'ru');
    const { client } = makeClient(() => offersResponse([makeOffer()]));
    renderOffers(client);

    await waitFor(() =>
      expect(screen.getAllByText(ru.offers.normalizedPriceLabel).length).toBeGreaterThan(0),
    );
    expect(screen.getAllByText('за 1 литр').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/12\s*500,00 UZS/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/2\s*083,333333 UZS/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(ru.offers.freshnessFresh).length).toBeGreaterThan(0);
  });

  it('redirects logged-out visitors to login with the product return path', async () => {
    const { client, calls } = makeClient(() => offersResponse([]));
    renderOffers(client);

    await waitFor(() =>
      expect(nav.replace).toHaveBeenCalledWith(
        '/login?returnTo=%2Fstore%2Fcompany-1%2Fproducts%2Fproduct-1',
      ),
    );
    expect(calls).toHaveLength(0);
  });
});

describe('contact initiation', () => {
  it('shows phone and Telegram actions only for available channels', async () => {
    establish();
    const offers = [
      makeOffer({ id: 'phone-offer', dealer: { companyId: 'd1', name: 'Phone Dealer', logoUrl: null }, contactChannels: { phone: true, telegram: false } }),
      makeOffer({ id: 'telegram-offer', dealer: { companyId: 'd2', name: 'Telegram Dealer', logoUrl: null }, contactChannels: { phone: false, telegram: true } }),
      makeOffer({ id: 'none-offer', dealer: { companyId: 'd3', name: 'No Channel Dealer', logoUrl: null }, contactChannels: { phone: false, telegram: false } }),
    ];
    const { client } = makeClient(() => offersResponse(offers));
    renderOffers(client);

    expect(await screen.findByText('Phone Dealer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: uz.contact.phone })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: uz.contact.telegram })).toBeInTheDocument();
    expect(screen.getByText(uz.contact.noChannels)).toBeInTheDocument();
  });

  it('opens the confirmation dialog without calling the Contact API', async () => {
    establish();
    const user = userEvent.setup();
    const offer = makeOffer({ contactChannels: { phone: true, telegram: false } });
    const { client, calls } = makeClient(() => offersResponse([offer]));
    renderOffers(client);

    await screen.findByText('Diler A');
    await user.click(screen.getByRole('button', { name: uz.contact.phone }));

    expect(screen.getByRole('dialog', { name: uz.contact.confirmTitle })).toBeInTheDocument();
    expect(calls.filter((call) => call.url.includes('/contact'))).toHaveLength(0);
  });

  it('submits exactly one contact request after explicit confirmation', async () => {
    establish();
    const user = userEvent.setup();
    const offer = makeOffer({ contactChannels: { phone: true, telegram: false } });
    const { client, calls } = makeClient((call) => {
      if (call.url.includes('/contact')) {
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
      return offersResponse([offer]);
    });
    renderOffers(client);

    await screen.findByText('Diler A');
    await user.click(screen.getByRole('button', { name: uz.contact.phone }));
    await user.click(screen.getByRole('button', { name: uz.contact.confirmContact }));

    await waitFor(() =>
      expect(calls.filter((call) => call.url.includes('/contact'))).toHaveLength(1),
    );
    expect(calls.find((call) => call.url.includes('/contact'))?.body).toEqual({
      channel: 'phone',
    });
  });

  it('shows the destination only after a successful response and clears it on dismiss', async () => {
    establish();
    const user = userEvent.setup();
    const offer = makeOffer({ contactChannels: { phone: true, telegram: false } });
    const { client } = makeClient((call) => {
      if (call.url.includes('/contact')) {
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
      return offersResponse([offer]);
    });
    renderOffers(client);

    await screen.findByText('Diler A');
    await user.click(screen.getByRole('button', { name: uz.contact.phone }));
    await user.click(screen.getByRole('button', { name: uz.contact.confirmContact }));

    expect(await screen.findByText('+998901112233')).toBeInTheDocument();
    const callLink = screen.getByRole('link', { name: uz.contact.callAction });
    expect(callLink).toHaveAttribute('href', 'tel:+998901112233');

    await user.click(screen.getByRole('button', { name: uz.contact.dismiss }));
    expect(screen.queryByText('+998901112233')).not.toBeInTheDocument();
  });

  it('prevents duplicate submission while pending', async () => {
    establish();
    const user = userEvent.setup();
    const offer = makeOffer({ contactChannels: { phone: true, telegram: false } });
    const gate = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      if (call.url.includes('/contact')) {
        return gate.promise;
      }
      return offersResponse([offer]);
    });
    renderOffers(client);

    await screen.findByText('Diler A');
    await user.click(screen.getByRole('button', { name: uz.contact.phone }));
    const confirmButton = screen.getByRole('button', { name: uz.contact.confirmContact });
    await user.click(confirmButton);
    await user.click(confirmButton);

    expect(calls.filter((call) => call.url.includes('/contact'))).toHaveLength(1);

    gate.resolve(
      jsonResponse(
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
      ),
    );
    await screen.findByText('+998901112233');
  });

  it('closes confirmation and blocks another contact during Retry-After', async () => {
    establish();
    const user = userEvent.setup();
    const offer = makeOffer({ contactChannels: { phone: true, telegram: true } });
    const { client, calls } = makeClient((call) => call.url.includes('/contact')
      ? errorResponse(429, 'CONTACT_RATE_LIMITED', { headers: { 'retry-after': '30' } })
      : offersResponse([offer]));
    renderOffers(client);
    await screen.findByText('Diler A');
    const phone = screen.getByRole('button', { name: uz.contact.phone });
    await user.click(phone);
    await user.click(screen.getByRole('button', { name: uz.contact.confirmContact }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(phone).toBeDisabled();
    const telegram = screen.getByRole('button', { name: uz.contact.telegram });
    expect(telegram).toBeDisabled();
    await user.click(telegram);
    expect(calls.filter((call) => call.url.includes('/contact'))).toHaveLength(1);
  });

  it('does not replay a contact request after a network failure', async () => {
    establish();
    const user = userEvent.setup();
    const offer = makeOffer({ contactChannels: { phone: true, telegram: false } });
    const { client, calls } = makeClient((call) => {
      if (call.url.includes('/contact')) {
        throw new Error('offline');
      }
      return offersResponse([offer]);
    });
    renderOffers(client);

    await screen.findByText('Diler A');
    await user.click(screen.getByRole('button', { name: uz.contact.phone }));
    await user.click(screen.getByRole('button', { name: uz.contact.confirmContact }));

    expect(await screen.findByText(uz.contact.notConfirmed)).toBeInTheDocument();
    expect(calls.filter((call) => call.url.includes('/contact'))).toHaveLength(1);
  });

  it('refreshes offers and hides the action after a 404 contact response', async () => {
    establish();
    const user = userEvent.setup();
    const offer = makeOffer({ contactChannels: { phone: true, telegram: false } });
    let offerCalls = 0;
    const { client, calls } = makeClient((call) => {
      if (call.url.includes('/contact')) {
        return errorResponse(404, 'RESOURCE_NOT_FOUND');
      }
      offerCalls += 1;
      return offersResponse([offer]);
    });
    renderOffers(client);

    await screen.findByText('Diler A');
    await user.click(screen.getByRole('button', { name: uz.contact.phone }));
    await user.click(screen.getByRole('button', { name: uz.contact.confirmContact }));

    expect(screen.queryByRole('button', { name: uz.contact.phone })).not.toBeInTheDocument();
    await waitFor(() => expect(offerCalls).toBe(2));
    expect(calls.filter((call) => call.url.includes('/contact'))).toHaveLength(1);
  });

  it('builds a safe Telegram URL from a valid username', async () => {
    establish();
    const user = userEvent.setup();
    const offer = makeOffer({ contactChannels: { phone: false, telegram: true } });
    const { client } = makeClient((call) => {
      if (call.url.includes('/contact')) {
        return jsonResponse(
          {
            data: {
              id: 'contact-2',
              offerId: 'offer-1',
              channel: 'telegram',
              destination: '@dealer_tg',
              occurredAt: '2026-01-01T00:00:00.000Z',
            },
          },
          201,
        );
      }
      return offersResponse([offer]);
    });
    renderOffers(client);

    await screen.findByText('Diler A');
    await user.click(screen.getByRole('button', { name: uz.contact.telegram }));
    await user.click(screen.getByRole('button', { name: uz.contact.confirmContact }));

    const link = await screen.findByRole('link', { name: uz.contact.openTelegramAction });
    expect(link).toHaveAttribute('href', 'https://t.me/dealer_tg');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAttribute('target', '_blank');
  });
});
