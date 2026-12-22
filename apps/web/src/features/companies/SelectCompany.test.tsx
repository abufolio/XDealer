import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApiClient } from '../../lib/api/client';
import type { Company } from '../../lib/api/companies';
import type { CompanyStatus, CompanyType } from '../../lib/api/contracts';
import { sessionStore } from '../../lib/api/session';
import { clearLogoutFailure, clearLogoutIntent } from '../../lib/auth/session-intent';
import { fillTemplate, getDictionary } from '../../messages';
import { LocaleProvider } from '../../providers/LocaleProvider';
import { SessionProvider } from '../../providers/SessionProvider';
import { createMockFetch, deferred, errorResponse, jsonResponse, type RecordedCall } from '../../test/http';
import { SelectCompany } from './SelectCompany';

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

function listResponse(companies: Company[]) {
  return jsonResponse({
    data: companies,
    meta: { page: 1, limit: 100, total: companies.length, totalPages: companies.length === 0 ? 0 : 1 },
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

function renderSelect(client: ReturnType<typeof makeClient>['client']) {
  return render(
    <LocaleProvider>
      <SessionProvider>
        <SelectCompany client={client} />
      </SessionProvider>
    </LocaleProvider>,
  );
}

function establish() {
  sessionStore.establish({ accessToken: 'access-1', refreshToken: 'refresh-1', expiresIn: 900 });
}

afterEach(() => {
  sessionStore.clear();
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearLogoutIntent();
  clearLogoutFailure();
});

describe('company selection', () => {
  it('redirects a logged-out visitor to /login with a validated return path', async () => {
    const { client, calls } = makeClient(() => listResponse([]));
    renderSelect(client);

    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith('/login?returnTo=%2Fselect-company'),
    );
    expect(calls).toHaveLength(0);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('shows a loading state while companies are fetched', async () => {
    establish();
    const gate = deferred<Response>();
    const { client } = makeClient(() => gate.promise);
    renderSelect(client);

    expect(screen.getByText(uz.companies.loading)).toBeInTheDocument();
    expect(screen.getByText(uz.companies.membershipNotice)).toBeInTheDocument();
    gate.resolve(listResponse([]));
    expect(await screen.findByText(uz.companies.emptyTitle)).toBeInTheDocument();
  });

  it('shows an empty state when the user has no companies', async () => {
    establish();
    const { client } = makeClient(() => listResponse([]));
    renderSelect(client);

    expect(await screen.findByText(uz.companies.emptyTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.companies.emptyDescription)).toBeInTheDocument();
  });

  it('shows one store company and requires explicit selection', async () => {
    establish();
    const user = userEvent.setup();
    const company = makeCompany({ id: 'company-1', name: 'Yagona Do‘kon' });
    const { client, calls } = makeClient(() => listResponse([company]));
    renderSelect(client);

    expect(await screen.findByText('Yagona Do‘kon')).toBeInTheDocument();
    expect(screen.getByText(uz.companies.typeStore)).toBeInTheDocument();
    expect(screen.getByText(uz.companies.statusVerified)).toBeInTheDocument();
    expect(screen.getByText(uz.companies.regionAvailable)).toBeInTheDocument();
    expect(router.push).not.toHaveBeenCalled();
    expect(calls[0]!.headers.get('x-company-id')).toBeNull();

    await user.click(
      screen.getByRole('button', {
        name: fillTemplate(uz.companies.selectCompanyAria, { name: 'Yagona Do‘kon' }),
      }),
    );
    expect(router.push).toHaveBeenCalledWith('/store/company-1');
  });

  it('shows multiple companies and selects store and dealer with route ids', async () => {
    establish();
    const user = userEvent.setup();
    const store = makeCompany({ id: 'store-1', name: 'Do‘kon A', type: 'store' });
    const dealer = makeCompany({ id: 'dealer-1', name: 'Diler B', type: 'dealer' });
    const { client } = makeClient(() => listResponse([store, dealer]));
    renderSelect(client);

    expect(await screen.findByText('Do‘kon A')).toBeInTheDocument();
    expect(screen.getByText('Diler B')).toBeInTheDocument();
    expect(screen.queryByText(uz.companies.regionMissingBadge)).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: fillTemplate(uz.companies.selectCompanyAria, { name: 'Diler B' }),
      }),
    );
    expect(router.push).toHaveBeenCalledWith('/dealer/dealer-1');
  });

  it('shows a warning for a store company without a region', async () => {
    establish();
    const store = makeCompany({ id: 'store-1', regionId: null });
    const { client } = makeClient(() => listResponse([store]));
    renderSelect(client);

    expect(await screen.findByText(uz.companies.regionMissingBadge)).toBeInTheDocument();
    expect(screen.getByText(uz.companies.regionMissingWarning)).toBeInTheDocument();
  });

  it('disables distributor companies with a clear explanation', async () => {
    establish();
    const user = userEvent.setup();
    const distributor = makeCompany({
      id: 'dist-1',
      name: 'Distribyutor C',
      type: 'distributor',
    });
    const { client } = makeClient(() => listResponse([distributor]));
    renderSelect(client);

    expect(await screen.findByText('Distribyutor C')).toBeInTheDocument();
    expect(
      screen.getByText(
        `${uz.companies.unsupportedDistributor} ${uz.companies.distributorDisabledHint}`,
      ),
    ).toBeInTheDocument();
    const button = screen.getByRole('button', {
      name: fillTemplate(uz.companies.selectCompanyAria, { name: 'Distribyutor C' }),
    });
    expect(button).toBeDisabled();
    await user.click(button);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('shows pending dealer verification and allows entering the dealer workspace', async () => {
    establish();
    const user = userEvent.setup();
    const dealer = makeCompany({
      id: 'dealer-1',
      name: 'Yangi Diler',
      type: 'dealer',
      status: 'pending' as CompanyStatus,
    });
    const { client } = makeClient(() => listResponse([dealer]));
    renderSelect(client);

    expect(await screen.findByText(uz.companies.pendingDealerNotice)).toBeInTheDocument();
    expect(screen.getByText(uz.companies.typeDealer)).toBeInTheDocument();
    expect(screen.getByText(uz.companies.statusPending)).toBeInTheDocument();
    const button = screen.getByRole('button', {
      name: fillTemplate(uz.companies.selectCompanyAria, { name: 'Yangi Diler' }),
    });
    expect(button).toBeEnabled();
    await user.click(button);
    expect(router.push).toHaveBeenCalledWith('/dealer/dealer-1');
  });

  it('does not treat a listed owner record as proof of active membership', async () => {
    establish();
    const user = userEvent.setup();
    const ownerOnly = makeCompany({
      id: 'owner-company',
      name: 'Egasi Kompaniya',
      type: 'dealer' as CompanyType,
      primaryUserId: 'user-1',
    });
    const { client, calls } = makeClient(() => listResponse([ownerOnly]));
    renderSelect(client);

    expect(await screen.findByText('Egasi Kompaniya')).toBeInTheDocument();
    expect(screen.getByText(uz.companies.membershipNotice)).toBeInTheDocument();
    expect(calls[0]!.headers.get('x-company-id')).toBeNull();
    expect(router.push).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('button', {
        name: fillTemplate(uz.companies.selectCompanyAria, { name: 'Egasi Kompaniya' }),
      }),
    );
    // The route carries only the companyId; the API enforces membership later.
    expect(router.push).toHaveBeenCalledWith('/dealer/owner-company');
  });

  it('shows a localized error when the company list cannot be loaded', async () => {
    establish();
    const { client } = makeClient(() => errorResponse(500, 'INTERNAL_ERROR'));
    renderSelect(client);

    expect(await screen.findByText(uz.companies.errorTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.apiErrors.server)).toBeInTheDocument();
    expect(screen.queryByText('SERVER_DIAGNOSTIC_INTERNAL_ERROR')).not.toBeInTheDocument();
  });
});
