import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApiClient } from '../../lib/api/client';
import { sessionStore } from '../../lib/api/session';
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
import { DealerOfferCreateScreen } from './DealerOfferCreateScreen';

const nav = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
}));

const uz = getDictionary('uz');

function makeProduct(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'product-1',
    name: 'Coca-Cola 1.5 L',
    nameUz: 'Coca-Cola 1.5 L',
    nameRu: null,
    brand: 'Coca-Cola',
    category: 'Ichimliklar',
    dimension: 'volume',
    baseUnit: 'milliliter',
    baseQuantity: '1500.000',
    barcode: null,
    packagingType: 'bottle',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function productsResponse(items: Array<Record<string, unknown>>) {
  return jsonResponse({
    data: items,
    meta: { page: 1, limit: 20, total: items.length, totalPages: 1 },
  });
}

function companyResponse(id: string) {
  return jsonResponse({
    data: {
      id,
      type: 'dealer',
      name: `Dealer ${id}`,
      status: 'verified',
      regionId: 'region-1',
      primaryUserId: 'user-1',
    },
  });
}

function makeClient(handler: (call: RecordedCall) => Response | Promise<Response>) {
  const mock = createMockFetch(handler);
  const client = createApiClient({ baseUrl: '/api/v1', session: sessionStore, fetchImpl: mock.fetchImpl });
  return { client, calls: mock.calls };
}

function renderScreen(client: ReturnType<typeof makeClient>['client'], companyId = 'company-1') {
  const view = render(
    <LocaleProvider>
      <SessionProvider>
        <DealerOfferCreateScreen client={client} companyId={companyId} />
      </SessionProvider>
    </LocaleProvider>,
  );
  return {
    ...view,
    rerenderScreen: (nextCompanyId: string) =>
      view.rerender(
        <LocaleProvider>
          <SessionProvider>
            <DealerOfferCreateScreen client={client} companyId={nextCompanyId} />
          </SessionProvider>
        </LocaleProvider>,
      ),
  };
}

function establish() {
  sessionStore.establish({ accessToken: 'access-dealer-create', refreshToken: 'refresh-1', expiresIn: 900 });
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 20; index += 1) {
    await Promise.resolve();
  }
}

function renderStrictScreen(client: ReturnType<typeof makeClient>['client']) {
  return render(
    <StrictMode>
      <LocaleProvider>
        <SessionProvider>
          <DealerOfferCreateScreen client={client} companyId="company-1" />
        </SessionProvider>
      </LocaleProvider>
    </StrictMode>,
  );
}

async function fillCreateForm(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(await screen.findByRole('button', { name: /Coca-Cola 1.5 L/ }));
  await user.type(screen.getByLabelText(`${uz.dealer.priceLabel} *`), '15000.00');
  await user.click(screen.getByRole('button', { name: uz.dealer.create }));
}

beforeEach(() => {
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

describe('dealer offer creation', () => {
  it('creates an offer and navigates to the new offer detail', async () => {
    establish();
    const user = userEvent.setup();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/companies/company-1')) return companyResponse('company-1');
      if (call.method === 'POST') {
        return jsonResponse({ data: { id: 'offer-9' } }, 201);
      }
      return productsResponse([makeProduct()]);
    });
    renderScreen(client);

    await user.click(await screen.findByRole('button', { name: /Coca-Cola 1.5 L/ }));
    await user.type(screen.getByLabelText(`${uz.dealer.priceLabel} *`), '15000.00');
    await user.clear(screen.getByLabelText(`${uz.dealer.minOrderLabel} *`));
    await user.type(screen.getByLabelText(`${uz.dealer.minOrderLabel} *`), '2');
    await user.click(screen.getByRole('button', { name: uz.dealer.create }));

    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
    const post = calls.find((call) => call.method === 'POST');
    expect(post?.url).toBe('/api/v1/companies/company-1/offers');
    expect(post?.body).toEqual({
      productId: 'product-1',
      price: '15000.00',
      sellingUnit: 'piece',
      minOrderQty: 2,
      availabilityStatus: 'in_stock',
      packQuantity: null,
      priceValidUntil: null,
    });
    expect(nav.push).toHaveBeenCalledWith('/dealer/company-1/offers/offer-9');
  });

  it('searches products with the new query and resets to the first page', async () => {
    establish();
    const user = userEvent.setup();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/companies/company-1')) return companyResponse('company-1');
      const params = new URL(call.url, 'http://localhost').searchParams;
      if (params.get('q') === 'pepsi') {
        return productsResponse([makeProduct({ id: 'product-2', name: 'Pepsi 1 L' })]);
      }
      if (params.get('page') === '2') {
        return jsonResponse({
          data: [makeProduct({ id: 'product-3', name: 'Ikkinchi Mahsulot' })],
          meta: { page: 2, limit: 20, total: 21, totalPages: 2 },
        });
      }
      return jsonResponse({
        data: [makeProduct()],
        meta: { page: 1, limit: 20, total: 21, totalPages: 2 },
      });
    });
    renderScreen(client);
    expect(await screen.findByRole('button', { name: /Coca-Cola 1.5 L/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: new RegExp(uz.pagination.next) }));
    expect(await screen.findByRole('button', { name: /Ikkinchi Mahsulot/ })).toBeInTheDocument();

    await user.type(
      screen.getByPlaceholderText(uz.storeSearch.queryPlaceholder),
      'pepsi',
    );
    await user.click(screen.getByRole('button', { name: uz.storeSearch.searchAction }));
    expect(await screen.findByRole('button', { name: /Pepsi 1 L/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ikkinchi Mahsulot/ })).not.toBeInTheDocument();

    const searchCall = calls.find(
      (call) => new URL(call.url, 'http://localhost').searchParams.get('q') === 'pepsi',
    );
    const params = new URL(searchCall?.url ?? '', 'http://localhost').searchParams;
    expect(params.get('page')).toBe('1');
  });

  it('does not navigate when a create response resolves after unmount', async () => {
    establish();
    const user = userEvent.setup();
    const postGate = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      if (call.method === 'POST') return postGate.promise;
      if (call.url.endsWith('/companies/company-1')) return companyResponse('company-1');
      return productsResponse([makeProduct()]);
    });
    const view = renderScreen(client);
    await fillCreateForm(user);
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));

    view.unmount();
    postGate.resolve(jsonResponse({ data: { id: 'offer-9' } }, 201));
    await flushMicrotasks();

    expect(nav.push).not.toHaveBeenCalled();
  });

  it('ignores a create rejection after unmount without navigation or unhandled errors', async () => {
    establish();
    const user = userEvent.setup();
    const postGate = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      if (call.method === 'POST') return postGate.promise;
      if (call.url.endsWith('/companies/company-1')) return companyResponse('company-1');
      return productsResponse([makeProduct()]);
    });
    const view = renderScreen(client);
    await fillCreateForm(user);
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));

    view.unmount();
    postGate.resolve(errorResponse(409, 'OFFER_DUPLICATE'));
    await flushMicrotasks();

    expect(nav.push).not.toHaveBeenCalled();
  });

  it('still navigates to the created offer under React Strict Mode', async () => {
    establish();
    const user = userEvent.setup();
    const { client, calls } = makeClient((call) => {
      if (call.method === 'POST') return jsonResponse({ data: { id: 'offer-9' } }, 201);
      if (call.url.endsWith('/companies/company-1')) return companyResponse('company-1');
      return productsResponse([makeProduct()]);
    });
    renderStrictScreen(client);
    await fillCreateForm(user);

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/dealer/company-1/offers/offer-9'));
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('does not navigate from a stale create response after the company changes', async () => {
    establish();
    const user = userEvent.setup();
    const postGate = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      if (call.method === 'POST') return postGate.promise;
      if (call.url.endsWith('/companies/company-2')) return companyResponse('company-2');
      if (call.url.endsWith('/companies/company-1')) return companyResponse('company-1');
      return productsResponse([makeProduct()]);
    });
    const view = renderScreen(client);

    await user.click(await screen.findByRole('button', { name: /Coca-Cola 1.5 L/ }));
    await user.type(screen.getByLabelText(`${uz.dealer.priceLabel} *`), '15000.00');
    await user.click(screen.getByRole('button', { name: uz.dealer.create }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));

    view.rerenderScreen('company-2');
    await waitFor(() =>
      expect(calls.some((call) => call.url.endsWith('/companies/company-2'))).toBe(true),
    );
    expect(screen.getByLabelText(`${uz.dealer.priceLabel} *`)).toHaveValue('');
    expect(screen.queryByText(/Coca-Cola 1.5 L/)).toBeInTheDocument();

    postGate.resolve(jsonResponse({ data: { id: 'offer-9' } }, 201));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(nav.push).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: uz.dealer.create })).not.toBeDisabled();
  });
});
