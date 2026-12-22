import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApiClient } from '../../lib/api/client';
import type { Company } from '../../lib/api/companies';
import type { CompanyStatus } from '../../lib/api/contracts';
import { sessionStore } from '../../lib/api/session';
import {
  clearLogoutFailure,
  clearLogoutIntent,
  getLogoutFailureSnapshot,
} from '../../lib/auth/session-intent';
import { getDictionary } from '../../messages';
import { LocaleProvider } from '../../providers/LocaleProvider';
import { SessionProvider } from '../../providers/SessionProvider';
import { createMockFetch, deferred, errorResponse, jsonResponse, type RecordedCall } from '../../test/http';
import { CompanyWorkspace, type WorkspaceKind } from './CompanyWorkspace';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const uz = getDictionary('uz');

function makeCompany(overrides: Partial<Company> = {}): Company {
  return {
    id: 'company-1',
    type: 'store',
    name: 'Demo Store',
    stir: null,
    legalAddress: null,
    regionId: 'region-1',
    districtId: null,
    logoUrl: null,
    description: null,
    status: 'verified',
    verifiedAt: '2026-01-01T00:00:00.000Z',
    verifiedBy: null,
    suspendedAt: null,
    suspendedReason: null,
    primaryUserId: 'user-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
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

function renderWorkspace(
  client: ReturnType<typeof makeClient>['client'],
  kind: WorkspaceKind = 'store',
  companyId = 'company-1',
) {
  return render(
    <LocaleProvider>
      <SessionProvider>
        <CompanyWorkspace client={client} kind={kind} companyId={companyId} />
      </SessionProvider>
    </LocaleProvider>,
  );
}

function establish(accessToken = 'access-1', refreshToken = 'refresh-1') {
  sessionStore.establish({ accessToken, refreshToken, expiresIn: 900 });
}

afterEach(() => {
  sessionStore.clear();
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearLogoutIntent();
  clearLogoutFailure();
});

describe('workspace shell', () => {
  it('shows the selected store company identity and no fake market data', async () => {
    establish();
    const user = userEvent.setup();
    const company = makeCompany({ id: 'company-1', name: 'Mening Do‘konim' });
    const { client, calls } = makeClient((call) => {
      if (call.url === '/api/v1/companies/company-1') {
        return jsonResponse({ data: company });
      }
      return errorResponse(500, 'UNEXPECTED');
    });
    renderWorkspace(client);

    expect(await screen.findByText('Mening Do‘konim')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: uz.workspace.storeTitle })).toBeInTheDocument();
    expect(screen.getAllByText(uz.companies.typeStore).length).toBeGreaterThan(0);
    expect(screen.getAllByText(uz.companies.statusVerified).length).toBeGreaterThan(0);
    expect(screen.getByText(uz.workspace.nextMilestoneStore)).toBeInTheDocument();
    expect(screen.getByText(uz.workspace.noDemoData)).toBeInTheDocument();

    // No demo marketplace data, search, or offer-management actions.
    expect(screen.queryByText(/Coca-Cola/i)).not.toBeInTheDocument();
    expect(screen.queryByText(uz.dealer.createTitle)).not.toBeInTheDocument();
    const buttonNames = screen
      .getAllByRole('button')
      .map((button) => button.textContent)
      .filter((name) => name !== 'UZ' && name !== 'RU');
    expect(buttonNames).toEqual([
      uz.auth.logout,
      uz.workspace.openSearch,
      uz.workspace.backToCompanies,
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers.get('x-company-id')).toBeNull();

    await user.click(screen.getByRole('button', { name: uz.workspace.openSearch }));
    expect(router.push).toHaveBeenCalledWith('/store/company-1/search');
  });

  it('shows a region warning for a store without a region', async () => {
    establish();
    const store = makeCompany({ id: 'company-1', regionId: null });
    const { client } = makeClient(() => jsonResponse({ data: store }));
    renderWorkspace(client);

    expect(await screen.findByText(uz.workspace.regionMissing)).toBeInTheDocument();
    expect(screen.getByText(uz.companies.regionMissingBadge)).toBeInTheDocument();
  });

  it('shows dealer pending verification without claiming public publishing', async () => {
    establish();
    const dealer = makeCompany({
      id: 'company-1',
      name: 'Diler Demo',
      type: 'dealer',
      status: 'pending' as CompanyStatus,
      stir: '123456789',
    });
    const { client } = makeClient(() => jsonResponse({ data: dealer }));
    renderWorkspace(client, 'dealer');

    expect(await screen.findByText(uz.workspace.dealerPending)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: uz.workspace.dealerTitle })).toBeInTheDocument();
    expect(screen.getAllByText(uz.companies.statusPending).length).toBeGreaterThan(0);
    expect(screen.getByText(uz.workspace.nextMilestoneDealer)).toBeInTheDocument();
  });

  it('keeps store and dealer workspaces separate', async () => {
    establish();
    const dealer = makeCompany({ id: 'company-1', type: 'dealer', status: 'verified' });
    const { client } = makeClient(() => jsonResponse({ data: dealer }));
    const view = renderWorkspace(client, 'store');
    expect(await screen.findByText(uz.workspace.wrongTypeStore)).toBeInTheDocument();
    expect(screen.queryByText(uz.workspace.nextMilestoneStore)).not.toBeInTheDocument();
    view.unmount();

    const store = makeCompany({ id: 'company-1', type: 'store', status: 'verified' });
    const second = makeClient(() => jsonResponse({ data: store }));
    renderWorkspace(second.client, 'dealer');
    expect(await screen.findByText(uz.workspace.wrongTypeDealer)).toBeInTheDocument();
    expect(screen.queryByText(uz.workspace.nextMilestoneDealer)).not.toBeInTheDocument();
  });

  it('handles a company-scoped 403 without switching the company automatically', async () => {
    establish();
    const user = userEvent.setup();
    const { client, calls } = makeClient((call) => {
      if (call.url === '/api/v1/companies/company-1') {
        return errorResponse(403, 'AUTH_FORBIDDEN');
      }
      if (call.url.startsWith('/api/v1/companies?')) {
        return jsonResponse({
          data: [makeCompany({ id: 'other', name: 'Boshqa Kompaniya' })],
          meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
        });
      }
      return errorResponse(500, 'UNEXPECTED');
    });
    renderWorkspace(client, 'store', 'company-1');

    expect(await screen.findByText(uz.companies.accessLostTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.companies.accessLostDescription)).toBeInTheDocument();

    // GET /companies was refreshed, but the explicit route was preserved.
    await waitFor(() =>
      expect(calls.some((call) => call.url.startsWith('/api/v1/companies?'))).toBe(true),
    );
    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.queryByText('Boshqa Kompaniya')).not.toBeInTheDocument();

    expect(screen.getByRole('button', { name: uz.auth.logout })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: uz.companies.chooseAnother }));
    expect(router.push).toHaveBeenCalledWith('/select-company');
  });

  it('redirects logged-out visitors to /login with the workspace return path', async () => {
    const { client, calls } = makeClient(() => jsonResponse({ data: makeCompany() }));
    renderWorkspace(client, 'store', 'company-1');

    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        '/login?returnTo=%2Fstore%2Fcompany-1',
      ),
    );
    expect(calls).toHaveLength(0);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('clears the session and redirects when refresh fails after a 401', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url === '/api/v1/companies/company-1') {
        return errorResponse(401, 'AUTH_INVALID_TOKEN');
      }
      if (call.url === '/api/v1/auth/refresh') {
        return errorResponse(401, 'AUTH_REFRESH_REUSE');
      }
      return errorResponse(500, 'UNEXPECTED');
    });
    renderWorkspace(client, 'store', 'company-1');

    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        '/login?returnTo=%2Fstore%2Fcompany-1&reason=session-expired',
      ),
    );
    expect(sessionStore.getSnapshot().accessToken).toBeNull();
    expect(sessionStore.getSnapshot().refreshToken).toBeNull();
    expect(calls.filter((call) => call.url.endsWith('/auth/refresh'))).toHaveLength(1);
    expect(calls.filter((call) => call.url.endsWith('/companies/company-1'))).toHaveLength(1);
    expect(router.replace).toHaveBeenCalledTimes(1);
  });

  it('clears the session immediately on logout and ignores a late refresh response', async () => {
    establish();
    const user = userEvent.setup();
    const refreshGate = deferred<Response>();
    let refreshStarted = false;
    const { client, calls } = makeClient((call) => {
      if (call.url === '/api/v1/companies/company-1') {
        return errorResponse(401, 'AUTH_INVALID_TOKEN');
      }
      if (call.url === '/api/v1/auth/refresh') {
        refreshStarted = true;
        return refreshGate.promise;
      }
      if (call.url === '/api/v1/auth/logout') {
        return new Response(null, { status: 204 });
      }
      return errorResponse(500, 'UNEXPECTED');
    });
    renderWorkspace(client, 'store', 'company-1');

    await waitFor(() => expect(refreshStarted).toBe(true));

    await user.click(screen.getByRole('button', { name: uz.auth.logout }));

    await waitFor(() => expect(sessionStore.getSnapshot().accessToken).toBeNull());
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        '/login?returnTo=%2Fstore%2Fcompany-1&reason=logged-out',
      ),
    );

    refreshGate.resolve(
      jsonResponse({
        data: {
          accessToken: 'stale-access',
          refreshToken: 'stale-refresh',
          tokenType: 'Bearer',
          expiresIn: 900,
        },
      }),
    );
    await waitFor(() =>
      expect(calls.filter((call) => call.url.endsWith('/auth/refresh'))).toHaveLength(1),
    );

    // Give the late refresh response time to settle; the session must stay cleared.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sessionStore.getSnapshot()).toMatchObject({
      accessToken: null,
      refreshToken: null,
    });
  });

  it('reports a failed server-side logout while keeping the local session cleared', async () => {
    establish();
    const user = userEvent.setup();
    const { client } = makeClient((call) => {
      if (call.url === '/api/v1/companies/company-1') {
        return jsonResponse({ data: makeCompany() });
      }
      if (call.url === '/api/v1/auth/logout') {
        return errorResponse(500, 'INTERNAL_ERROR');
      }
      return errorResponse(500, 'UNEXPECTED');
    });
    renderWorkspace(client);

    await screen.findByText('Demo Store');
    await user.click(screen.getByRole('button', { name: uz.auth.logout }));

    await waitFor(() => expect(sessionStore.getSnapshot().accessToken).toBeNull());
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        '/login?returnTo=%2Fstore%2Fcompany-1&reason=logged-out',
      ),
    );
    await waitFor(() => expect(getLogoutFailureSnapshot()).toBe(true));
  });
});
