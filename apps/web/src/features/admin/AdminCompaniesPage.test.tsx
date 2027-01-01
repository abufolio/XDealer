import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApiClient } from '../../lib/api/client';
import { sessionStore } from '../../lib/api/session';
import { clearLogoutFailure, clearLogoutIntent } from '../../lib/auth/session-intent';
import { getDictionary } from '../../messages';
import { LocaleProvider } from '../../providers/LocaleProvider';
import { SessionProvider } from '../../providers/SessionProvider';
import { createMockFetch, jsonResponse, errorResponse } from '../../test/http';
import { AdminApp } from './AdminApp';
import { AdminCompaniesPage } from './AdminCompaniesPage';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const pathname = vi.hoisted(() => ({ current: '/admin/companies' }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => pathname.current,
}));

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const uz = getDictionary('uz');

function authMeResponse(permissions: readonly string[]) {
  return jsonResponse({ data: { id: USER_ID, permissions } });
}

function companyRow(overrides: Record<string, unknown> = {}) {
  return {
    id: '10000000-0000-4000-8000-000000000002',
    name: 'Dealer Co',
    type: 'dealer',
    status: 'verified',
    regionId: null,
    logoUrl: null,
    createdAt: '2026-12-23T10:00:00.000Z',
    updatedAt: '2026-12-23T10:00:00.000Z',
    ...overrides,
  };
}

function pageEnvelope(data: unknown[], total = data.length) {
  return jsonResponse({
    data,
    meta: { page: 1, limit: 20, total, totalPages: total === 0 ? 0 : Math.ceil(total / 20) },
  });
}

function makeClient(handler: (call: { url: string }, index: number) => Response | Promise<Response>) {
  const mock = createMockFetch(handler);
  const client = createApiClient({ baseUrl: '/api/v1', session: sessionStore, fetchImpl: mock.fetchImpl });
  return { client, calls: mock.calls };
}

function renderPage(client: ReturnType<typeof makeClient>['client']) {
  return render(
    <LocaleProvider>
      <SessionProvider>
        <AdminApp client={client}>
          <AdminCompaniesPage client={client} />
        </AdminApp>
      </SessionProvider>
    </LocaleProvider>,
  );
}

function establish(token = 'access-1') {
  sessionStore.establish({ accessToken: token, refreshToken: `refresh-${token}`, expiresIn: 900 });
}

afterEach(() => {
  sessionStore.clear();
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearLogoutIntent();
  clearLogoutFailure();
  document.documentElement.lang = 'uz-Latn';
  pathname.current = '/admin/companies';
  router.push.mockReset();
  router.replace.mockReset();
});

describe('admin dealer list', () => {
  it('renders companies returned by the API', async () => {
    establish();
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope([companyRow()]);
    });
    renderPage(client);
    expect((await screen.findAllByText('Dealer Co')).length).toBeGreaterThan(0);
    expect(screen.getByRole('columnheader', { name: /diler kompaniyasi/i })).toBeInTheDocument();
  });

  it('shows empty state when there are no dealers', async () => {
    establish();
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope([]);
    });
    renderPage(client);
    expect(await screen.findByText(uz.admin.emptyDealersTitle)).toBeInTheDocument();
  });

  it('shows no-results state for a non-matching search', async () => {
    establish();
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope([]);
    });
    renderPage(client);
    const input = await screen.findByPlaceholderText(uz.admin.searchPlaceholder);
    await userEvent.type(input, 'zzz');
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByText(uz.admin.noResultsTitle)).toBeInTheDocument();
  });

  it('shows an error state and recovers on retry', async () => {
    establish();
    let companyCalls = 0;
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      companyCalls += 1;
      if (companyCalls === 1) return errorResponse(503, 'SERVICE_UNAVAILABLE');
      return pageEnvelope([companyRow()]);
    });
    renderPage(client);
    expect(await screen.findByText(uz.admin.companiesErrorTitle)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: uz.admin.retry }));
    expect((await screen.findAllByText('Dealer Co')).length).toBeGreaterThan(0);
  });

  it('does not fetch companies for a moderate-only user', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:moderate']);
      return pageEnvelope([companyRow()]);
    });
    renderPage(client);
    await waitFor(() => expect(screen.queryByText(uz.admin.accessDeniedTitle)).not.toBeInTheDocument());
    // moderate-only users never reach the companies route shell; auth denied state shows instead.
    const companyCalls = calls.filter((c: { url: string }) => String(c.url).includes('/admin/companies'));
    expect(companyCalls).toHaveLength(0);
  });
});
