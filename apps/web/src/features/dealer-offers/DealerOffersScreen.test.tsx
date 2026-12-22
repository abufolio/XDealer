import { render, screen, waitFor } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApiClient } from '../../lib/api/client';
import { sessionStore } from '../../lib/api/session';
import { clearLogoutFailure, clearLogoutIntent } from '../../lib/auth/session-intent';
import { getDictionary } from '../../messages';
import { LocaleProvider } from '../../providers/LocaleProvider';
import { SessionProvider } from '../../providers/SessionProvider';
import {
  createMockFetch,
  errorResponse,
  jsonResponse,
  type RecordedCall,
} from '../../test/http';
import { DealerOffersScreen } from './DealerOffersScreen';

const nav = vi.hoisted(() => {
  let current = '/dealer/company-1/offers';
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of [...listeners]) listener();
  };
  return {
    push: vi.fn((url: string) => {
      current = url;
      emit();
    }),
    replace: vi.fn((url: string) => {
      current = url;
      emit();
    }),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => current,
    reset: (url = '/dealer/company-1/offers') => {
      current = url;
      emit();
    },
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

function makeClient(handler: (call: RecordedCall, index: number) => Response) {
  const mock = createMockFetch(handler);
  const client = createApiClient({ baseUrl: '/api/v1', session: sessionStore, fetchImpl: mock.fetchImpl });
  return { client, calls: mock.calls };
}

function companyResponse(status = 'verified') {
  return jsonResponse({ data: { id: 'company-1', type: 'dealer', name: 'Dealer Co', status, regionId: 'region-1' } });
}

function offersResponse(items: Array<Record<string, unknown>>) {
  return jsonResponse({ data: items, meta: { page: 1, limit: 20, total: items.length, totalPages: 1 } });
}

function renderScreen(client: ReturnType<typeof makeClient>['client']) {
  return render(
    <LocaleProvider>
      <SessionProvider>
        <DealerOffersScreen client={client} companyId="company-1" />
      </SessionProvider>
    </LocaleProvider>,
  );
}

function establish() {
  sessionStore.establish({ accessToken: 'access-dealer-1', refreshToken: 'refresh-1', expiresIn: 900 });
}

beforeEach(() => {
  nav.reset('/dealer/company-1/offers');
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

describe('dealer offer management', () => {
  it('loads and renders dealer offers', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/companies/company-1')) return companyResponse();
      return offersResponse([
        {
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
        },
      ]);
    });
    renderScreen(client);
    expect(await screen.findByText('Coca-Cola 1.5 L')).toBeInTheDocument();
    expect(screen.getByText('12 500,00 UZS')).toBeInTheDocument();
    expect(calls.some((call) => call.url.includes('/offers'))).toBe(true);
  });

  it('shows an empty state when no offers exist', async () => {
    establish();
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/companies/company-1')) return companyResponse();
      return offersResponse([]);
    });
    renderScreen(client);
    expect(await screen.findByText(uz.dealer.emptyTitle)).toBeInTheDocument();
  });

  it('shows permission denial on 403', async () => {
    establish();
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/companies/company-1')) return companyResponse();
      return errorResponse(403, 'AUTH_FORBIDDEN');
    });
    renderScreen(client);
    expect(await screen.findByText(uz.permissions.deniedTitle)).toBeInTheDocument();
  });
});
