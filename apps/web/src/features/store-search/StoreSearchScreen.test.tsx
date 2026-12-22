import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApiClient } from '../../lib/api/client';
import { sessionStore } from '../../lib/api/session';
import type { StoreSearchProductView } from '../../lib/api/store-search';
import { clearLogoutFailure, clearLogoutIntent } from '../../lib/auth/session-intent';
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
import { StoreSearchScreen } from './StoreSearchScreen';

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
    reset: (url = '/store/company-1/search') => {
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

function makeProduct(overrides: Partial<StoreSearchProductView> = {}): StoreSearchProductView {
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
    dealerCount: 3,
    comparisonBasis: 'per_liter',
    lowestNormalizedPrice: { amount: '2083.333333', currency: 'UZS', basis: 'per_liter' },
    mostRecentOfferConfirmation: '2026-12-20T09:30:00.000Z',
    ...overrides,
  };
}

function pageResponse(
  data: StoreSearchProductView[],
  meta: { page?: number; limit?: number; total?: number; totalPages?: number } = {},
) {
  const total = meta.total ?? data.length;
  return jsonResponse({
    data,
    meta: {
      page: meta.page ?? 1,
      limit: meta.limit ?? 20,
      total,
      totalPages: meta.totalPages ?? (total === 0 ? 0 : Math.ceil(total / (meta.limit ?? 20))),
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

function renderSearch(
  client: ReturnType<typeof makeClient>['client'],
  companyId = 'company-1',
) {
  const view = render(
    <LocaleProvider>
      <SessionProvider>
        <StoreSearchScreen client={client} companyId={companyId} />
      </SessionProvider>
    </LocaleProvider>,
  );
  return {
    ...view,
    rerenderSearch: (nextCompanyId: string) =>
      view.rerender(
        <LocaleProvider>
          <SessionProvider>
            <StoreSearchScreen client={client} companyId={nextCompanyId} />
          </SessionProvider>
        </LocaleProvider>,
      ),
  };
}

function establish() {
  sessionStore.establish({ accessToken: 'access-search-1', refreshToken: 'refresh-1', expiresIn: 900 });
}

function queryOf(call: RecordedCall): URLSearchParams {
  const question = call.url.indexOf('?');
  return new URLSearchParams(question === -1 ? '' : call.url.slice(question + 1));
}

beforeEach(() => {
  nav.reset('/store/company-1/search');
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

describe('store product search', () => {
  it('shows an initial loading state, then renders result cards from API fields', async () => {
    establish();
    const gate = deferred<Response>();
    const { client, calls } = makeClient(() => gate.promise);
    renderSearch(client);

    expect(screen.getByText(uz.storeSearch.loadingSearch)).toBeInTheDocument();

    gate.resolve(pageResponse([makeProduct()]));
    expect(await screen.findByText('Coca-Cola 1.5 L')).toBeInTheDocument();
    expect(screen.getByText('Кока-Кола 1,5 л')).toBeInTheDocument();
    expect(screen.getByText('Coca-Cola')).toBeInTheDocument();
    expect(screen.getByText('Ichimliklar')).toBeInTheDocument();
    expect(screen.getByText(/Hajm · 1 500 millilitr/)).toBeInTheDocument();
    expect(screen.getByText('2 083,333333 UZS')).toBeInTheDocument();
    expect(screen.getByText('1 litr uchun')).toBeInTheDocument();
    expect(screen.getByText('3 ta diler taklifi')).toBeInTheDocument();
    expect(screen.getByText(uz.storeSearch.lastConfirmation, { exact: false })).toBeInTheDocument();

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url.split('?')[0]).toBe('/api/v1/companies/company-1/search');
    expect(queryOf(calls[0]!).get('page')).toBe('1');
    expect(queryOf(calls[0]!).get('limit')).toBe('20');
    expect(queryOf(calls[0]!).get('sort')).toBe('relevance');
    expect(calls[0]!.headers.get('authorization')).toBe('Bearer access-search-1');
    expect(calls[0]!.headers.get('x-company-id')).toBeNull();
  });

  it('submits a query, updates the URL, and fetches the new results', async () => {
    establish();
    const user = userEvent.setup();
    const milk = makeProduct({ id: 'milk-1', name: 'Sut 1 L', nameRu: null });
    const { client, calls } = makeClient((call) => {
      if (call.url.includes('q=milk')) {
        return pageResponse([milk], { total: 1 });
      }
      return pageResponse([]);
    });
    renderSearch(client);
    expect(await screen.findByText(uz.storeSearch.emptyTitle)).toBeInTheDocument();

    await user.type(screen.getByLabelText(uz.storeSearch.queryLabel), 'milk');
    await user.click(screen.getByRole('button', { name: uz.storeSearch.searchAction }));

    expect(nav.push).toHaveBeenCalledWith('/store/company-1/search?q=milk');
    expect(await screen.findByText('Sut 1 L')).toBeInTheDocument();
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(queryOf(calls[1]!).get('q')).toBe('milk');
    expect(queryOf(calls[1]!).get('page')).toBe('1');
  });

  it('applies brand, category, and barcode filters together', async () => {
    establish();
    const user = userEvent.setup();
    const { client, calls } = makeClient(() => pageResponse([]));
    renderSearch(client);
    await screen.findByText(uz.storeSearch.emptyTitle);

    await user.type(screen.getByLabelText(uz.storeSearch.brandLabel), 'Fresh');
    await user.type(screen.getByLabelText(uz.storeSearch.categoryLabel), 'Dairy');
    await user.type(screen.getByLabelText(uz.storeSearch.barcodeLabel), '4780000000001');
    await user.click(screen.getByRole('button', { name: uz.storeSearch.searchAction }));

    expect(nav.push).toHaveBeenCalledWith(
      '/store/company-1/search?brand=Fresh&category=Dairy&barcode=4780000000001',
    );
    await waitFor(() => expect(calls).toHaveLength(2));
    const params = queryOf(calls[1]!);
    expect(params.get('brand')).toBe('Fresh');
    expect(params.get('category')).toBe('Dairy');
    expect(params.get('barcode')).toBe('4780000000001');
  });

  it('restores search state from the URL and shows result count and pagination', async () => {
    establish();
    nav.reset('/store/company-1/search?q=milk&brand=Fresh&sort=name&page=2');
    const { client, calls } = makeClient(() =>
      pageResponse([makeProduct()], { page: 2, total: 45, totalPages: 3 }),
    );
    renderSearch(client);

    expect(await screen.findByText('Coca-Cola 1.5 L')).toBeInTheDocument();
    expect(screen.getByLabelText(uz.storeSearch.queryLabel)).toHaveValue('milk');
    expect(screen.getByLabelText(uz.storeSearch.brandLabel)).toHaveValue('Fresh');
    expect(screen.getByLabelText(uz.storeSearch.sortLabel)).toHaveValue('name');
    expect(screen.getByText('Jami 45 ta mahsulot')).toBeInTheDocument();
    expect(screen.getByText('2 / 3')).toBeInTheDocument();

    const params = queryOf(calls[0]!);
    expect(params.get('q')).toBe('milk');
    expect(params.get('brand')).toBe('Fresh');
    expect(params.get('sort')).toBe('name');
    expect(params.get('page')).toBe('2');
    expect(params.get('limit')).toBe('20');
  });

  it('restores state on browser back and forward navigation', async () => {
    establish();
    nav.reset('/store/company-1/search?q=milk');
    const { client, calls } = makeClient((call) => {
      if (call.url.includes('q=juice')) {
        return pageResponse([makeProduct({ id: 'juice', name: 'Sharbat', nameRu: null })]);
      }
      return pageResponse([makeProduct({ id: 'milk', name: 'Sut', nameRu: null })]);
    });
    renderSearch(client);
    expect(await screen.findByText('Sut')).toBeInTheDocument();

    act(() => nav.navigate('/store/company-1/search?q=juice'));
    expect(await screen.findByText('Sharbat')).toBeInTheDocument();
    expect(screen.getByLabelText(uz.storeSearch.queryLabel)).toHaveValue('juice');
    expect(screen.queryByText('Sut')).not.toBeInTheDocument();

    act(() => nav.navigate('/store/company-1/search?q=milk'));
    expect(await screen.findByText('Sut')).toBeInTheDocument();
    expect(screen.getByLabelText(uz.storeSearch.queryLabel)).toHaveValue('milk');
    expect(calls).toHaveLength(3);
  });

  it('shows an empty state and a clear-filters action', async () => {
    establish();
    const user = userEvent.setup();
    nav.reset('/store/company-1/search?q=nothing');
    const { client } = makeClient(() => pageResponse([]));
    renderSearch(client);

    expect(await screen.findByText(uz.storeSearch.emptyTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.storeSearch.emptyDescription)).toBeInTheDocument();
    const clearButtons = screen.getAllByRole('button', { name: uz.storeSearch.clearFilters });
    expect(clearButtons.length).toBeGreaterThan(0);
    await user.click(clearButtons[clearButtons.length - 1]!);
    expect(nav.push).toHaveBeenCalledWith('/store/company-1/search');
  });

  it('handles a server error, hides raw diagnostics, and retries', async () => {
    establish();
    const user = userEvent.setup();
    let attempts = 0;
    const { client, calls } = makeClient(() => {
      attempts += 1;
      if (attempts === 1) {
        return errorResponse(500, 'INTERNAL_ERROR');
      }
      return pageResponse([makeProduct()]);
    });
    renderSearch(client);

    expect(await screen.findByText(uz.storeSearch.errorTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.apiErrors.server)).toBeInTheDocument();
    expect(screen.queryByText(/SERVER_DIAGNOSTIC/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: uz.common.retry }));
    expect(await screen.findByText('Coca-Cola 1.5 L')).toBeInTheDocument();
    expect(calls).toHaveLength(2);
  });

  it.each([
    [400, 'VALIDATION_FAILED', 'validation'],
    [404, 'RESOURCE_NOT_FOUND', 'notFound'],
    [503, 'DEPENDENCY_UNAVAILABLE', 'serviceUnavailable'],
  ] as const)('maps HTTP %i to localized copy', async (status, code, messageKey) => {
    establish();
    const { client } = makeClient(() => errorResponse(status, code));
    renderSearch(client);

    expect(await screen.findByText(uz.storeSearch.errorTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.apiErrors[messageKey])).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(`SERVER_DIAGNOSTIC_${code}`))).not.toBeInTheDocument();
  });

  it('maps network failures to localized copy', async () => {
    establish();
    const { client } = makeClient(() => {
      throw new Error('offline');
    });
    renderSearch(client);

    expect(await screen.findByText(uz.apiErrors.network)).toBeInTheDocument();
    expect(screen.queryByText(/offline/)).not.toBeInTheDocument();
  });

  it('handles 403 access loss without switching the company or redirecting to login', async () => {
    establish();
    const user = userEvent.setup();
    const { client, calls } = makeClient(() => errorResponse(403, 'AUTH_FORBIDDEN'));
    renderSearch(client);

    expect(await screen.findByText(uz.storeSearch.accessDeniedTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.storeSearch.accessDeniedDescription)).toBeInTheDocument();
    expect(nav.push).not.toHaveBeenCalled();
    expect(nav.replace).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).not.toContain('/companies?');

    await user.click(screen.getByRole('button', { name: uz.companies.chooseAnother }));
    expect(nav.push).toHaveBeenCalledWith('/select-company');
  });

  it('handles 422 missing store region with an explanation and no UUID input', async () => {
    establish();
    const user = userEvent.setup();
    const { client } = makeClient(() => errorResponse(422, 'UNPROCESSABLE_ENTITY'));
    renderSearch(client);

    expect(await screen.findByText(uz.storeSearch.regionRequiredTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.storeSearch.regionRequiredDescription)).toBeInTheDocument();
    expect(screen.queryByText(/regionId/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: uz.storeSearch.searchAction })).not.toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: uz.storeSearch.backToWorkspace })[0]!);
    expect(nav.push).toHaveBeenCalledWith('/store/company-1');
  });

  it('respects 429 Retry-After and prevents repeated submissions during the cooldown', async () => {
    establish();
    const { client, calls } = makeClient(() =>
      errorResponse(429, 'RATE_LIMITED', { headers: { 'retry-after': '7' } }),
    );
    renderSearch(client);

    expect(await screen.findByText(uz.apiErrors.rateLimited)).toBeInTheDocument();
    expect(
      screen.getByText(/Iltimos, \d+ soniyadan keyin qayta urinib ko‘ring/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: uz.storeSearch.searchAction })).toBeDisabled();
    expect(screen.getByRole('button', { name: uz.common.retry })).toBeDisabled();
    expect(calls).toHaveLength(1);
  });

  it('sorts through the API and resets the page', async () => {
    establish();
    const user = userEvent.setup();
    nav.reset('/store/company-1/search?page=2');
    const { client, calls } = makeClient(() => pageResponse([makeProduct()], { page: 1, total: 1 }));
    renderSearch(client);
    await screen.findByText('Coca-Cola 1.5 L');

    await user.selectOptions(screen.getByLabelText(uz.storeSearch.sortLabel), 'name');

    expect(nav.push).toHaveBeenCalledWith('/store/company-1/search?sort=name');
    await waitFor(() => expect(calls).toHaveLength(2));
    const params = queryOf(calls[1]!);
    expect(params.get('sort')).toBe('name');
    expect(params.get('page')).toBe('1');
  });

  it('paginates using the URL and restores the previous page', async () => {
    establish();
    const user = userEvent.setup();
    const { client, calls } = makeClient((call) => {
      const params = queryOf(call);
      if (params.get('page') === '2') {
        return pageResponse([makeProduct({ id: 'p2', name: 'Sahifa 2 mahsuloti', nameRu: null })], {
          page: 2,
          total: 45,
          totalPages: 3,
        });
      }
      return pageResponse([makeProduct({ id: 'p1', name: 'Sahifa 1 mahsuloti', nameRu: null })], {
        page: 1,
        total: 45,
        totalPages: 3,
      });
    });
    renderSearch(client);
    expect(await screen.findByText('Sahifa 1 mahsuloti')).toBeInTheDocument();
    expect(screen.getByText('1 / 3')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: new RegExp(uz.pagination.next) }));
    expect(nav.push).toHaveBeenCalledWith('/store/company-1/search?page=2');
    expect(await screen.findByText('Sahifa 2 mahsuloti')).toBeInTheDocument();
    expect(screen.getByText('2 / 3')).toBeInTheDocument();
    expect(queryOf(calls[calls.length - 1]!).get('page')).toBe('2');

    await user.click(screen.getByRole('button', { name: new RegExp(uz.pagination.previous) }));
    expect(nav.push).toHaveBeenLastCalledWith('/store/company-1/search');
    expect(await screen.findByText('Sahifa 1 mahsuloti')).toBeInTheDocument();
  });

  it('cancels obsolete requests and never displays a stale response', async () => {
    establish();
    nav.reset('/store/company-1/search?q=milk');
    const first = deferred<Response>();
    const second = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      if (call.url.includes('q=juice')) {
        return second.promise;
      }
      return first.promise;
    });
    renderSearch(client);
    await waitFor(() => expect(calls).toHaveLength(1));

    act(() => nav.navigate('/store/company-1/search?q=juice'));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[0]!.signal?.aborted).toBe(true);

    second.resolve(pageResponse([makeProduct({ id: 'juice', name: 'Yangi natija', nameRu: null })]));
    expect(await screen.findByText('Yangi natija')).toBeInTheDocument();

    first.resolve(pageResponse([makeProduct({ id: 'old', name: 'Eski natija', nameRu: null })]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText('Eski natija')).not.toBeInTheDocument();
    expect(screen.getByText('Yangi natija')).toBeInTheDocument();
  });

  it('ignores a stale response after the company id changes and sends no X-Company-Id', async () => {
    establish();
    const first = deferred<Response>();
    const second = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      if (call.url.includes('/companies/company-2/')) {
        return second.promise;
      }
      return first.promise;
    });
    const view = renderSearch(client, 'company-1');
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.url.split('?')[0]).toBe('/api/v1/companies/company-1/search');

    view.rerenderSearch('company-2');
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[0]!.signal?.aborted).toBe(true);
    expect(calls[1]!.url.split('?')[0]).toBe('/api/v1/companies/company-2/search');

    second.resolve(pageResponse([makeProduct({ id: 'c2', name: 'Ikkinchi kompaniya', nameRu: null })]));
    expect(await screen.findByText('Ikkinchi kompaniya')).toBeInTheDocument();

    first.resolve(pageResponse([makeProduct({ id: 'c1', name: 'Birinchi kompaniya', nameRu: null })]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText('Birinchi kompaniya')).not.toBeInTheDocument();

    for (const call of calls) {
      expect(call.headers.get('x-company-id')).toBeNull();
    }
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(document.body.innerHTML).not.toContain('access-search-1');
    expect(nav.push.mock.calls.flat().join(' ')).not.toContain('access-search-1');
  });

  it('takes the company id only from the route and ignores query parameters with the same name', async () => {
    establish();
    nav.reset('/store/company-1/search?companyId=company-999&q=milk');
    const { client, calls } = makeClient(() => pageResponse([makeProduct()], { total: 1 }));
    renderSearch(client, 'company-1');

    expect(await screen.findByText('Coca-Cola 1.5 L')).toBeInTheDocument();
    expect(calls[0]!.url.split('?')[0]).toBe('/api/v1/companies/company-1/search');
    expect(queryOf(calls[0]!).get('companyId')).toBeNull();
    expect(calls[0]!.headers.get('x-company-id')).toBeNull();
  });

  it('redirects to login when the session cannot be refreshed after a 401', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url === '/api/v1/auth/refresh') {
        return errorResponse(401, 'AUTH_REFRESH_REUSE');
      }
      return errorResponse(401, 'AUTH_INVALID_TOKEN');
    });
    renderSearch(client);

    await waitFor(() =>
      expect(nav.replace).toHaveBeenCalledWith(
        '/login?returnTo=%2Fstore%2Fcompany-1%2Fsearch&reason=session-expired',
      ),
    );
    expect(sessionStore.getSnapshot().accessToken).toBeNull();
    expect(calls.filter((call) => call.url.endsWith('/auth/refresh'))).toHaveLength(1);
    expect(nav.replace).toHaveBeenCalledTimes(1);
  });
});
