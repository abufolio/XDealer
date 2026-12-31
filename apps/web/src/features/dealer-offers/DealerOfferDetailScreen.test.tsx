import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
import { DealerOfferDetailScreen } from './DealerOfferDetailScreen';

const nav = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
}));

const uz = getDictionary('uz');

function makeOffer(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'offer-1',
    companyId: 'company-1',
    productId: 'product-1',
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
    priceValidUntil: '2026-12-31',
    lastConfirmedAt: '2026-12-20T09:30:00.000Z',
    status: 'active',
    freshness: 'fresh',
    normalizedPrice: '2083.333333',
    normalizedPriceBasis: 'per_liter',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-20T09:30:00.000Z',
    ...overrides,
  };
}

function companyResponse(id: string, status = 'verified') {
  return jsonResponse({
    data: {
      id,
      type: 'dealer',
      name: `Dealer ${id}`,
      status,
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

function renderScreen(
  client: ReturnType<typeof makeClient>['client'],
  companyId = 'company-1',
  offerId = 'offer-1',
) {
  const view = render(
    <LocaleProvider>
      <SessionProvider>
        <DealerOfferDetailScreen client={client} companyId={companyId} offerId={offerId} />
      </SessionProvider>
    </LocaleProvider>,
  );
  return {
    ...view,
    rerenderScreen: (nextCompanyId: string, nextOfferId: string) =>
      view.rerender(
        <LocaleProvider>
          <SessionProvider>
            <DealerOfferDetailScreen
              client={client}
              companyId={nextCompanyId}
              offerId={nextOfferId}
            />
          </SessionProvider>
        </LocaleProvider>,
      ),
  };
}

function establish() {
  sessionStore.establish({ accessToken: 'access-dealer-detail', refreshToken: 'refresh-1', expiresIn: 900 });
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 20; index += 1) {
    await Promise.resolve();
  }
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

describe('dealer offer detail lifecycle', () => {
  it('saves edited price, selling unit and pack quantity', async () => {
    establish();
    const user = userEvent.setup();
    const updated = makeOffer({
      price: '14000.00',
      sellingUnit: 'box',
      packQuantity: 6,
      minOrderQty: 3,
      normalizedPrice: '2333.333333',
      lastConfirmedAt: '2026-12-29T10:00:00.000Z',
    });
    const { client, calls } = makeClient((call) => {
      if (call.method === 'PATCH') return jsonResponse({ data: updated });
      if (call.url.endsWith('/companies/company-1')) return companyResponse('company-1');
      return jsonResponse({ data: makeOffer() });
    });
    renderScreen(client);

    const priceInput = await screen.findByLabelText(`${uz.dealer.priceLabel} *`);
    await user.clear(priceInput);
    await user.type(priceInput, '14000.00');
    await user.clear(screen.getByLabelText(`${uz.dealer.minOrderLabel} *`));
    await user.type(screen.getByLabelText(`${uz.dealer.minOrderLabel} *`), '3');
    await user.click(screen.getByRole('button', { name: uz.dealer.update }));

    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true));
    const patch = calls.find((call) => call.method === 'PATCH');
    expect(patch?.url).toBe('/api/v1/companies/company-1/offers/offer-1');
    expect(patch?.body).toEqual({
      price: '14000.00',
      sellingUnit: 'box',
      packQuantity: 6,
      minOrderQty: 3,
      availabilityStatus: 'in_stock',
      priceValidUntil: '2026-12-31',
    });
    expect(await screen.findByText('2 333,333333 UZS')).toBeInTheDocument();
  });

  it('does not send invalid price edits', async () => {
    establish();
    const user = userEvent.setup();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/companies/company-1')) return companyResponse('company-1');
      return jsonResponse({ data: makeOffer() });
    });
    renderScreen(client);

    const priceInput = await screen.findByLabelText(`${uz.dealer.priceLabel} *`);
    await user.clear(priceInput);
    await user.type(priceInput, '0');
    await user.click(screen.getByRole('button', { name: uz.dealer.update }));

    expect(await screen.findByText(uz.validation.formErrors)).toBeInTheDocument();
    expect(calls.some((call) => call.method !== 'GET')).toBe(false);
  });

  it('confirms and archives only after explicit dialog confirmation', async () => {
    establish();
    const user = userEvent.setup();
    const confirmed = makeOffer({ lastConfirmedAt: '2026-12-29T10:00:00.000Z' });
    const archived = makeOffer({ status: 'archived', lastConfirmedAt: '2026-12-29T10:00:00.000Z' });
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/companies/company-1')) return companyResponse('company-1');
      if (call.url.endsWith('/offers/offer-1/confirm')) return jsonResponse({ data: confirmed }, 201);
      if (call.url.endsWith('/offers/offer-1/archive')) return jsonResponse({ data: archived }, 201);
      return jsonResponse({ data: makeOffer() });
    });
    renderScreen(client);
    await screen.findByLabelText(`${uz.dealer.priceLabel} *`);

    await user.click(screen.getByRole('button', { name: uz.dealer.confirm }));
    const confirmDialog = screen.getByRole('dialog', { name: uz.dealer.confirm });
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    await user.click(within(confirmDialog).getByRole('button', { name: uz.dealer.confirm }));
    await waitFor(() =>
      expect(calls.filter((call) => call.url.endsWith('/offers/offer-1/confirm'))).toHaveLength(1),
    );

    await user.click(screen.getByRole('button', { name: uz.dealer.archive }));
    const archiveDialog = screen.getByRole('dialog', { name: uz.dealer.archive });
    expect(calls.some((call) => call.url.endsWith('/offers/offer-1/archive'))).toBe(false);
    await user.click(within(archiveDialog).getByRole('button', { name: uz.dealer.archive }));
    await waitFor(() =>
      expect(calls.filter((call) => call.url.endsWith('/offers/offer-1/archive'))).toHaveLength(1),
    );

    await waitFor(() => expect(screen.getByRole('button', { name: uz.dealer.update })).toBeDisabled());
    expect(screen.getByRole('button', { name: uz.dealer.confirm })).toBeDisabled();
    expect(screen.getByRole('button', { name: uz.dealer.archive })).toBeDisabled();
  });

  it('ignores a stale edit response after the company and offer change', async () => {
    establish();
    const user = userEvent.setup();
    const patchGate = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      if (call.method === 'PATCH') return patchGate.promise;
      if (call.url.endsWith('/companies/company-2')) return companyResponse('company-2');
      if (call.url.endsWith('/companies/company-2/offers/offer-2')) {
        return jsonResponse({ data: makeOffer({ id: 'offer-2', productName: 'Pepsi 1 L', price: '8000.00' }) });
      }
      if (call.url.endsWith('/companies/company-1')) return companyResponse('company-1');
      return jsonResponse({ data: makeOffer() });
    });
    const view = renderScreen(client);

    const priceInput = await screen.findByLabelText(`${uz.dealer.priceLabel} *`);
    await user.clear(priceInput);
    await user.type(priceInput, '99999.00');
    await user.click(screen.getByRole('button', { name: uz.dealer.update }));
    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true));

    view.rerenderScreen('company-2', 'offer-2');
    await waitFor(() =>
      expect(screen.getByText('Pepsi 1 L')).toBeInTheDocument(),
    );
    expect(screen.getByLabelText(`${uz.dealer.priceLabel} *`)).toHaveValue('8000.00');

    patchGate.resolve(
      jsonResponse({ data: makeOffer({ price: '99999.00', normalizedPrice: '16666.500000' }) }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.getByText('Pepsi 1 L')).toBeInTheDocument();
    expect(screen.getByLabelText(`${uz.dealer.priceLabel} *`)).toHaveValue('8000.00');
    expect(document.body.textContent ?? '').not.toContain('99999');
    expect(screen.queryByText(uz.apiErrors.server)).not.toBeInTheDocument();
  });

  it('ignores a stale archive failure after the company and offer change', async () => {
    establish();
    const user = userEvent.setup();
    const archiveGate = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/offers/offer-1/archive')) return archiveGate.promise;
      if (call.url.endsWith('/companies/company-2')) return companyResponse('company-2');
      if (call.url.endsWith('/companies/company-2/offers/offer-2')) {
        return jsonResponse({ data: makeOffer({ id: 'offer-2', productName: 'Pepsi 1 L', price: '8000.00' }) });
      }
      if (call.url.endsWith('/companies/company-1')) return companyResponse('company-1');
      return jsonResponse({ data: makeOffer() });
    });
    const view = renderScreen(client);
    await screen.findByLabelText(`${uz.dealer.priceLabel} *`);

    await user.click(screen.getByRole('button', { name: uz.dealer.archive }));
    const archiveDialog = screen.getByRole('dialog', { name: uz.dealer.archive });
    await user.click(within(archiveDialog).getByRole('button', { name: uz.dealer.archive }));
    await waitFor(() =>
      expect(calls.some((call) => call.url.endsWith('/offers/offer-1/archive'))).toBe(true),
    );

    view.rerenderScreen('company-2', 'offer-2');
    await waitFor(() => expect(screen.getByText('Pepsi 1 L')).toBeInTheDocument());

    archiveGate.resolve(errorResponse(500, 'INTERNAL_ERROR'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.queryByText(uz.apiErrors.server)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: uz.dealer.archive })).not.toBeDisabled();
  });

  it('ignores an edit response after unmount without navigation', async () => {
    establish();
    const user = userEvent.setup();
    const patchGate = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      if (call.method === 'PATCH') return patchGate.promise;
      if (call.url.endsWith('/companies/company-1')) return companyResponse('company-1');
      return jsonResponse({ data: makeOffer() });
    });
    const view = renderScreen(client);
    const priceInput = await screen.findByLabelText(`${uz.dealer.priceLabel} *`);
    await user.clear(priceInput);
    await user.type(priceInput, '14000.00');
    await user.click(screen.getByRole('button', { name: uz.dealer.update }));
    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true));

    view.unmount();
    patchGate.resolve(jsonResponse({ data: makeOffer({ price: '14000.00' }) }));
    await flushMicrotasks();

    expect(nav.push).not.toHaveBeenCalled();
  });

  it('ignores an archive failure after unmount', async () => {
    establish();
    const user = userEvent.setup();
    const archiveGate = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/offers/offer-1/archive')) return archiveGate.promise;
      if (call.url.endsWith('/companies/company-1')) return companyResponse('company-1');
      return jsonResponse({ data: makeOffer() });
    });
    const view = renderScreen(client);
    await screen.findByLabelText(`${uz.dealer.priceLabel} *`);

    await user.click(screen.getByRole('button', { name: uz.dealer.archive }));
    const archiveDialog = screen.getByRole('dialog', { name: uz.dealer.archive });
    await user.click(within(archiveDialog).getByRole('button', { name: uz.dealer.archive }));
    await waitFor(() =>
      expect(calls.some((call) => call.url.endsWith('/offers/offer-1/archive'))).toBe(true),
    );

    view.unmount();
    archiveGate.resolve(errorResponse(500, 'INTERNAL_ERROR'));
    await flushMicrotasks();

    expect(nav.push).not.toHaveBeenCalled();
  });

  it('disables edit and confirm for a suspended company', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/companies/company-1')) return companyResponse('company-1', 'suspended');
      return jsonResponse({ data: makeOffer() });
    });
    renderScreen(client);

    await screen.findByText(uz.permissions.offerManageDenied);
    expect(screen.getByRole('button', { name: uz.dealer.update })).toBeDisabled();
    expect(screen.getByRole('button', { name: uz.dealer.confirm })).toBeDisabled();
    expect(screen.getByLabelText(`${uz.dealer.priceLabel} *`)).toBeDisabled();
    expect(calls.some((call) => call.method !== 'GET')).toBe(false);
  });
});
