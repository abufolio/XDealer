import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApiClient } from '../../lib/api/client';
import { sessionStore } from '../../lib/api/session';
import { clearLogoutFailure, clearLogoutIntent } from '../../lib/auth/session-intent';
import { getDictionary } from '../../messages';
import { LocaleProvider } from '../../providers/LocaleProvider';
import { SessionProvider } from '../../providers/SessionProvider';
import { createMockFetch, deferred, errorResponse, jsonResponse } from '../../test/http';
import { AdminApp } from './AdminApp';
import { AdminCompaniesPage } from './AdminCompaniesPage';
import { resetAdminCompanyListMemory } from './adminCompanyListState';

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

function manyRows(count: number) {
  return Array.from({ length: count }, (_, index) =>
    companyRow({
      id: `10000000-0000-4000-8000-${String(index + 100).padStart(12, '0')}`,
      name: `Dealer ${index + 1}`,
      status: ['verified', 'pending', 'rejected', 'suspended'][index % 4],
    }),
  );
}

function pageEnvelope(
  data: unknown[],
  meta: { page?: number; limit?: number; total?: number; totalPages?: number } = {},
) {
  const limit = meta.limit ?? 20;
  const total = meta.total ?? data.length;
  const totalPages = meta.totalPages ?? (total === 0 ? 0 : Math.ceil(total / limit));
  return jsonResponse({
    data,
    meta: { page: meta.page ?? 1, limit, total, totalPages },
  });
}

interface Call {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
}

function makeClient(
  handler: (call: Call, index: number) => Response | Promise<Response>,
) {
  const mock = createMockFetch(handler as never);
  const client = createApiClient({
    baseUrl: '/api/v1',
    session: sessionStore,
    fetchImpl: mock.fetchImpl,
  });
  return { client, calls: mock.calls as Call[] };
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

function listCalls(calls: readonly Call[]): Call[] {
  return calls.filter((call) => call.url.includes('/admin/companies'));
}

function queryOf(call: Call): URLSearchParams {
  return new URL(call.url, 'http://localhost').searchParams;
}

function lastQuery(calls: readonly Call[]): URLSearchParams {
  const list = listCalls(calls);
  const last = list[list.length - 1];
  if (last === undefined) {
    throw new Error('No dealer list call was recorded.');
  }
  return queryOf(last);
}

afterEach(() => {
  vi.useRealTimers();
  resetAdminCompanyListMemory();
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

  it('does not fetch companies for a moderate-only user and waits for the denied state', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:moderate']);
      return pageEnvelope([companyRow()]);
    });
    renderPage(client);

    expect(await screen.findByText(uz.admin.companiesDeniedDescription)).toBeInTheDocument();
    expect(screen.getByText(uz.admin.accessDeniedTitle)).toBeInTheDocument();
    expect(screen.queryByRole('columnheader')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(uz.admin.searchPlaceholder)).not.toBeInTheDocument();

    // Give any late effect a chance to fire before asserting zero list calls.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(listCalls(calls)).toHaveLength(0);
    expect(calls.filter((call) => call.url.endsWith('/auth/me'))).toHaveLength(1);
  });

  it('does not fetch companies for an unauthenticated visitor', async () => {
    const { client, calls } = makeClient(() => authMeResponse(['dealer:read']));
    renderPage(client);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?returnTo=%2Fadmin'));
    expect(listCalls(calls)).toHaveLength(0);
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
    expect(screen.queryByText(/SERVER_DIAGNOSTIC/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: uz.admin.retry }));
    expect((await screen.findAllByText('Dealer Co')).length).toBeGreaterThan(0);
  });

  it('shows previous/next pagination only when more than one page exists', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope(manyRows(5), { page: 1, limit: 20, total: 5 });
    });
    renderPage(client);
    expect((await screen.findAllByText('Dealer 1')).length).toBeGreaterThan(0);
    expect(screen.getByText('1–5 / 5 ta diler')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: uz.admin.paginationLabel })).toBeNull();

    const multi = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope(manyRows(20), { page: 1, limit: 20, total: 45 });
    });
    const view = renderPage(multi.client);
    expect(
      await screen.findByRole('navigation', { name: uz.admin.paginationLabel }),
    ).toBeInTheDocument();
    expect(lastQuery(multi.calls).get('page')).toBe('1');
    view.unmount();
    expect(listCalls(calls).length).toBeGreaterThan(0);
  });
});

describe('search debounce and clearing', () => {
  it('debounces search input by 350ms and cancels rapid intermediate values', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope(manyRows(3), { page: 1, limit: 20, total: 3 });
    });
    renderPage(client);
    await screen.findAllByText('Dealer 1');
    expect(listCalls(calls)).toHaveLength(1);

    vi.useFakeTimers();
    const input = screen.getByPlaceholderText(uz.admin.searchPlaceholder);
    fireEvent.change(input, { target: { value: 'B' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    fireEvent.change(input, { target: { value: 'Be' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    fireEvent.change(input, { target: { value: 'Beta' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(349);
    });
    expect(listCalls(calls)).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(listCalls(calls)).toHaveLength(2);
    expect(lastQuery(calls).get('q')).toBe('Beta');
    expect(lastQuery(calls).get('page')).toBe('1');
  });

  it('resets to page 1 when the search is cleared with the keyboard', async () => {
    establish();
    const records = manyRows(45);
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      const url = new URL(call.url, 'http://localhost');
      const page = Number(url.searchParams.get('page') ?? '1');
      const limit = Number(url.searchParams.get('limit') ?? '20');
      const q = url.searchParams.get('q')?.toLowerCase();
      const filtered = q ? records.filter((r) => r.name.toLowerCase().includes(q)) : records;
      const start = (page - 1) * limit;
      return pageEnvelope(filtered.slice(start, start + limit), {
        page,
        limit,
        total: filtered.length,
      });
    });
    renderPage(client);
    await screen.findAllByText('Dealer 1');

    vi.useFakeTimers();
    const input = screen.getByPlaceholderText(uz.admin.searchPlaceholder);
    // 1. Enter a search query.
    fireEvent.change(input, { target: { value: 'Dealer' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(lastQuery(calls).get('q')).toBe('Dealer');
    expect(lastQuery(calls).get('page')).toBe('1');

    // 2. Navigate to a later result page.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(uz.admin.nextPage) }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(lastQuery(calls).get('page')).toBe('2');

    // 3-5. Clear the search text with the keyboard and wait for debounce.
    fireEvent.change(input, { target: { value: '' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(lastQuery(calls).get('page')).toBe('1');
    expect(lastQuery(calls).get('q')).toBeNull();
    expect(records.length).toBe(45);
  });

  it('resets to page 1 when the explicit clear button is used', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      const url = new URL(call.url, 'http://localhost');
      const page = Number(url.searchParams.get('page') ?? '1');
      return pageEnvelope(manyRows(45).slice((page - 1) * 20, page * 20), {
        page,
        limit: 20,
        total: 45,
      });
    });
    renderPage(client);
    await screen.findAllByText('Dealer 1');
    const input = screen.getByPlaceholderText(uz.admin.searchPlaceholder);
    fireEvent.change(input, { target: { value: 'Dealer' } });
    await waitFor(() => expect(lastQuery(calls).get('q')).toBe('Dealer'));

    fireEvent.click(screen.getByRole('button', { name: uz.admin.searchClear }));
    await waitFor(() => expect(lastQuery(calls).get('q')).toBeNull());
    expect(lastQuery(calls).get('page')).toBe('1');
    expect(input).toHaveValue('');
  });

  it('treats whitespace-only input as empty and does not duplicate requests', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope([companyRow()]);
    });
    renderPage(client);
    await screen.findAllByText('Dealer Co');
    expect(listCalls(calls)).toHaveLength(1);
    const input = screen.getByPlaceholderText(uz.admin.searchPlaceholder);
    fireEvent.change(input, { target: { value: '   ' } });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 420));
    });
    expect(listCalls(calls)).toHaveLength(1);
    expect(lastQuery(calls).get('q')).toBeNull();
  });

  it('keeps search, status and page resets correct when filters change during debounce', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope([companyRow()]);
    });
    renderPage(client);
    await screen.findAllByText('Dealer Co');
    const input = screen.getByPlaceholderText(uz.admin.searchPlaceholder);
    fireEvent.change(input, { target: { value: 'Beta' } });
    fireEvent.change(screen.getByLabelText(uz.admin.statusFilterLabel), {
      target: { value: 'pending' },
    });
    await waitFor(() => {
      const query = lastQuery(calls);
      expect(query.get('q')).toBe('Beta');
      expect(query.get('status')).toBe('pending');
      expect(query.get('page')).toBe('1');
    });
    expect(listCalls(calls).every((call) => queryOf(call).get('page') === '1')).toBe(true);
  });

  it('keeps the new sort parameter when sorting during debounce', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope([companyRow()]);
    });
    renderPage(client);
    await screen.findAllByText('Dealer Co');
    fireEvent.change(screen.getByPlaceholderText(uz.admin.searchPlaceholder), {
      target: { value: 'Beta' },
    });
    fireEvent.click(screen.getByRole('button', { name: new RegExp(uz.admin.columnCompany) }));
    await waitFor(() => {
      const query = lastQuery(calls);
      expect(query.get('q')).toBe('Beta');
      expect(query.get('sortBy')).toBe('name');
      expect(query.get('sortOrder')).toBe('asc');
      expect(query.get('page')).toBe('1');
    });
  });
});

describe('server-side sorting and pagination', () => {
  it('toggles sort direction for the desktop table headers', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope([companyRow()]);
    });
    renderPage(client);
    await screen.findAllByText('Dealer Co');
    const nameButton = screen.getByRole('button', { name: new RegExp(uz.admin.columnCompany) });
    fireEvent.click(nameButton);
    await act(async () => {
      await Promise.resolve();
    });
    expect(lastQuery(calls).get('sortBy')).toBe('name');
    expect(lastQuery(calls).get('sortOrder')).toBe('asc');
    fireEvent.click(nameButton);
    await act(async () => {
      await Promise.resolve();
    });
    expect(lastQuery(calls).get('sortOrder')).toBe('desc');

    const createdButton = screen.getByRole('button', { name: new RegExp(uz.admin.columnCreated) });
    fireEvent.click(createdButton);
    await act(async () => {
      await Promise.resolve();
    });
    {
      const query = lastQuery(calls);
      expect(query.get('sortBy')).toBe('createdAt');
      expect(query.get('sortOrder')).toBe('asc');
      expect(query.get('page')).toBe('1');
    }
  });

  it('provides mobile sorting parity with the same server contract', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope([companyRow()]);
    });
    renderPage(client);
    await screen.findAllByText('Dealer Co');
    const input = screen.getByPlaceholderText(uz.admin.searchPlaceholder);
    fireEvent.change(input, { target: { value: 'Dealer' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(screen.getByLabelText(uz.admin.statusFilterLabel), {
      target: { value: 'verified' },
    });
    await waitFor(() => expect(lastQuery(calls).get('status')).toBe('verified'));

    fireEvent.change(screen.getByRole('combobox', { name: uz.admin.sortLabel }), {
      target: { value: 'name' },
    });
    await act(async () => {
      await Promise.resolve();
    });
    {
      const query = lastQuery(calls);
      expect(query.get('sortBy')).toBe('name');
      expect(query.get('sortOrder')).toBe('asc');
      expect(query.get('q')).toBe('Dealer');
      expect(query.get('status')).toBe('verified');
      expect(query.get('page')).toBe('1');
    }
    const direction = screen.getByRole('button', { name: uz.admin.sortAscending });
    fireEvent.click(direction);
    await act(async () => {
      await Promise.resolve();
    });
    {
      const query = lastQuery(calls);
      expect(query.get('sortBy')).toBe('name');
      expect(query.get('sortOrder')).toBe('desc');
      expect(query.get('q')).toBe('Dealer');
      expect(query.get('status')).toBe('verified');
      expect(query.get('page')).toBe('1');
    }
    expect(screen.getByRole('button', { name: uz.admin.sortDescending })).toBeInTheDocument();
  });

  it('resets pagination on page-size change and sends the new limit', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      const url = new URL(call.url, 'http://localhost');
      const page = Number(url.searchParams.get('page') ?? '1');
      const limit = Number(url.searchParams.get('limit') ?? '20');
      return pageEnvelope(manyRows(45).slice((page - 1) * limit, page * limit), {
        page,
        limit,
        total: 45,
      });
    });
    renderPage(client);
    await screen.findAllByText('Dealer 1');
    fireEvent.click(screen.getByRole('button', { name: new RegExp(uz.admin.nextPage) }));
    await waitFor(() => expect(lastQuery(calls).get('page')).toBe('2'));
    fireEvent.change(screen.getByLabelText(uz.admin.pageSizeLabel), { target: { value: '50' } });
    await waitFor(() => {
      const query = lastQuery(calls);
      expect(query.get('limit')).toBe('50');
      expect(query.get('page')).toBe('1');
    });
  });

  it('recovers to page 1 when result counts shrink below the current page', async () => {
    establish();
    let shrink = false;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      const url = new URL(call.url, 'http://localhost');
      const page = Number(url.searchParams.get('page') ?? '1');
      if (shrink) {
        if (page === 1) {
          return pageEnvelope(manyRows(5), { page: 1, limit: 20, total: 5, totalPages: 1 });
        }
        return pageEnvelope([], { page: 2, limit: 20, total: 5, totalPages: 1 });
      }
      if (page === 1) {
        return pageEnvelope(manyRows(20), { page: 1, limit: 20, total: 45 });
      }
      return pageEnvelope(manyRows(20), { page: 2, limit: 20, total: 45 });
    });
    renderPage(client);
    await screen.findAllByText('Dealer 1');
    shrink = true;
    fireEvent.click(screen.getByRole('button', { name: new RegExp(uz.admin.nextPage) }));
    await waitFor(() => {
      const pages = listCalls(calls).map((call) => queryOf(call).get('page'));
      // 1 -> 2 (out of range response) -> recovered 1
      expect(pages).toEqual(['1', '2', '1']);
    });
    await waitFor(() => expect(screen.getByText('1–5 / 5 ta diler')).toBeInTheDocument());
  });

  it('shows a query-depth warning and caps accessible pages at the contract limit', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      const url = new URL(call.url, 'http://localhost');
      const limit = Number(url.searchParams.get('limit') ?? '20');
      return pageEnvelope(manyRows(limit), { page: 1, limit, total: 200000 });
    });
    renderPage(client);
    await screen.findAllByText('Dealer 1');
    fireEvent.change(screen.getByLabelText(uz.admin.pageSizeLabel), { target: { value: '100' } });
    await waitFor(() => expect(lastQuery(calls).get('limit')).toBe('100'));
    expect(await screen.findByText(uz.admin.depthWarningTitle)).toBeInTheDocument();
    expect(screen.getByText('1 / 100')).toBeInTheDocument();
  });

  it('reset filters clears search, status, sorting and limit', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope([companyRow()]);
    });
    renderPage(client);
    await screen.findAllByText('Dealer Co');
    fireEvent.change(screen.getByPlaceholderText(uz.admin.searchPlaceholder), {
      target: { value: 'Beta' },
    });
    fireEvent.change(screen.getByLabelText(uz.admin.statusFilterLabel), {
      target: { value: 'pending' },
    });
    fireEvent.change(screen.getByLabelText(uz.admin.pageSizeLabel), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: uz.admin.resetFilters }));
    await waitFor(() => {
      const query = lastQuery(calls);
      expect(query.get('page')).toBe('1');
      expect(query.get('limit')).toBe('20');
      expect(query.get('q')).toBeNull();
      expect(query.get('status')).toBeNull();
      expect(query.get('sortBy')).toBe('createdAt');
      expect(query.get('sortOrder')).toBe('desc');
    });
  });
});

describe('async request safety', () => {
  it('isolates stale successes and stale errors after a newer request', async () => {
    establish();
    const first = deferred<Response>();
    const second = deferred<Response>();
    let companyCall = 0;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      companyCall += 1;
      return companyCall === 1 ? first.promise : second.promise;
    });
    renderPage(client);
    await waitFor(() => expect(listCalls(calls)).toHaveLength(1));
    const input = screen.getByPlaceholderText(uz.admin.searchPlaceholder);
    await userEvent.type(input, 'Fresh{Enter}');
    await waitFor(() => expect(listCalls(calls)).toHaveLength(2));

    second.resolve(pageEnvelope([companyRow({ name: 'Fresh Co' })]));
    expect((await screen.findAllByText('Fresh Co')).length).toBeGreaterThan(0);

    await act(async () => {
      first.resolve(pageEnvelope([companyRow({ name: 'Stale Co' })]));
      await Promise.resolve();
    });
    expect(screen.queryByText('Stale Co')).not.toBeInTheDocument();
    expect(screen.getAllByText('Fresh Co').length).toBeGreaterThan(0);
  });

  it('ignores a stale error response that arrives after a newer success', async () => {
    establish();
    const first = deferred<Response>();
    const second = deferred<Response>();
    let companyCall = 0;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      companyCall += 1;
      return companyCall === 1 ? first.promise : second.promise;
    });
    renderPage(client);
    await waitFor(() => expect(listCalls(calls)).toHaveLength(1));
    await userEvent.type(
      screen.getByPlaceholderText(uz.admin.searchPlaceholder),
      'Fresh{Enter}',
    );
    await waitFor(() => expect(listCalls(calls)).toHaveLength(2));
    second.resolve(pageEnvelope([companyRow({ name: 'Fresh Co' })]));
    expect((await screen.findAllByText('Fresh Co')).length).toBeGreaterThan(0);
    await act(async () => {
      first.resolve(errorResponse(500, 'INTERNAL_SERVER_ERROR'));
      await Promise.resolve();
    });
    expect(screen.queryByText(uz.admin.companiesErrorTitle)).not.toBeInTheDocument();
  });
});

describe('authorization and 403 handling', () => {
  it('bounds the profile refresh when /auth/me still returns dealer:read', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return errorResponse(403, 'FORBIDDEN');
    });
    renderPage(client);

    expect(await screen.findByText(uz.admin.companiesDeniedDescription)).toBeInTheDocument();
    // Allow the bounded refresh and remount to settle.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    const list = listCalls(calls);
    expect(list.length).toBeLessThanOrEqual(2);
    expect(calls.filter((call) => call.url.endsWith('/auth/me')).length).toBeLessThanOrEqual(2);
    const settled = calls.length;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    expect(calls.length).toBe(settled);
    expect(screen.getByText(uz.admin.companiesDeniedDescription)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('refresh on a 403 removes the page when the refreshed profile loses ability to read dealer', async () => {
    establish();
    let meCalls = 0;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) {
        meCalls += 1;
        return meCalls === 1
          ? authMeResponse(['dealer:read'])
          : authMeResponse(['dealer:moderate']);
      }
      return errorResponse(403, 'FORBIDDEN');
    });
    renderPage(client);
    expect(await screen.findByText(uz.admin.companiesDeniedDescription)).toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(listCalls(calls)).toHaveLength(1);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('clears dealer data after permission loss on focus refresh', async () => {
    establish();
    let meCalls = 0;
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) {
        meCalls += 1;
        return meCalls === 1
          ? authMeResponse(['dealer:read'])
          : authMeResponse(['dealer:moderate']);
      }
      return pageEnvelope([companyRow({ name: 'Secret Dealer' })]);
    });
    renderPage(client);
    expect((await screen.findAllByText('Secret Dealer')).length).toBeGreaterThan(0);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await Promise.resolve();
    });
    expect(await screen.findByText(uz.admin.companiesDeniedDescription)).toBeInTheDocument();
    expect(screen.queryByText('Secret Dealer')).not.toBeInTheDocument();
  });
});

describe('rate limits and error UX', () => {
  it('shows a localized rate-limit message, respects Retry-After and recovers', async () => {
    establish();
    let companyCalls = 0;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      companyCalls += 1;
      if (companyCalls === 1) {
        return errorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': '1' } });
      }
      return pageEnvelope([companyRow()]);
    });
    renderPage(client);
    expect(await screen.findByText(uz.admin.rateLimitedTitle)).toBeInTheDocument();
    expect(screen.getByText(/1 soniya/)).toBeInTheDocument();
    expect(screen.queryByText(/SERVER_DIAGNOSTIC/)).not.toBeInTheDocument();
    const retry = screen.getByRole('button', { name: uz.admin.retry });
    expect(retry).toBeDisabled();

    await waitFor(() => expect(screen.getByRole('button', { name: uz.admin.retry })).toBeEnabled(), {
      timeout: 3500,
    });
    fireEvent.click(screen.getByRole('button', { name: uz.admin.retry }));
    expect((await screen.findAllByText('Dealer Co')).length).toBeGreaterThan(0);
    expect(listCalls(calls)).toHaveLength(2);
  });

  it('shows a localized network error and recovers on retry', async () => {
    establish();
    let companyCalls = 0;
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      companyCalls += 1;
      if (companyCalls === 1) {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return pageEnvelope([companyRow()]);
    });
    renderPage(client);
    expect(await screen.findByText(uz.admin.companiesErrorTitle)).toBeInTheDocument();
    expect(screen.getByText(getDictionary('uz').apiErrors.network)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: uz.admin.retry }));
    expect((await screen.findAllByText('Dealer Co')).length).toBeGreaterThan(0);
  });
});

describe('visual data formatting and logo fallback', () => {
  it('formats dates day-first and shows company initials for usable fallback', async () => {
    establish();
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope([
        companyRow({ name: 'Alpha Dealer', logoUrl: null }),
        companyRow({
          id: '10000000-0000-4000-8000-000000000003',
          name: 'Альфа Дистрибуция',
          logoUrl: 'https://example.test/broken.png',
        }),
      ]);
    });
    const { container } = renderPage(client);
    expect((await screen.findAllByText('Alpha Dealer')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('AD').length).toBeGreaterThan(0);
    expect(screen.getAllByText('АД').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/^\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}$/).length).toBeGreaterThan(0);

    const image = screen.getAllByRole('img', {
      name: uz.admin.logoAlt.replace('{name}', 'Альфа Дистрибуция'),
    })[0]!;
    fireEvent.error(image);
    expect(screen.getAllByText('АД').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.ui-company-logo[data-state="placeholder"]').length).toBeGreaterThan(0);
  });

  it('renders semantic status labels for all moderation states', async () => {
    establish();
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope(manyRows(4));
    });
    const { container } = renderPage(client);
    await screen.findAllByText('Dealer 1');
    for (const label of [
      uz.admin.statusVerified,
      uz.admin.statusPending,
      uz.admin.statusRejected,
      uz.admin.statusSuspended,
    ]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    const badges = container.querySelectorAll('.admin-status-badge');
    expect(badges.length).toBeGreaterThan(0);
    const table = screen.queryByRole('table');
    if (table !== null) {
      expect(within(table).getAllByText(uz.admin.statusVerified).length).toBeGreaterThan(0);
    }
  });

  it('links dealer names to detail pages in both desktop and mobile lists', async () => {
    establish();
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope([companyRow({ name: 'Alpha Dealer' })]);
    });
    renderPage(client);
    const links = await screen.findAllByRole('link', { name: 'Alpha Dealer' });
    expect(links.length).toBeGreaterThanOrEqual(2);
    for (const link of links) {
      expect(link).toHaveAttribute(
        'href',
        '/admin/companies/10000000-0000-4000-8000-000000000002',
      );
    }
  });
});

describe('ADMIN-07A remaining corrections', () => {
  it('uses a compact mobile placeholder with an accessible descriptive label', async () => {
    establish();
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope([companyRow()]);
    });
    renderPage(client);
    const input = await screen.findByPlaceholderText(uz.admin.searchPlaceholder);
    expect(uz.admin.searchPlaceholder).toBe('Diler qidirish');
    expect(input).toHaveAttribute('placeholder', 'Diler qidirish');
    expect(input).toHaveAttribute('aria-label', uz.admin.searchLabel);
  });

  it('blocks every list control during a 429 cooldown and permits a deliberate retry', async () => {
    establish();
    let callsCount = 0;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      callsCount += 1;
      if (callsCount === 1) {
        return errorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': '1' } });
      }
      return pageEnvelope([companyRow()]);
    });
    renderPage(client);
    expect(await screen.findByText(uz.admin.rateLimitedTitle)).toBeInTheDocument();
    const search = screen.getByPlaceholderText(uz.admin.searchPlaceholder);
    const status = screen.getByLabelText(uz.admin.statusFilterLabel);
    const pageSize = screen.getByLabelText(uz.admin.pageSizeLabel);
    const retry = screen.getByRole('button', { name: uz.admin.retry });
    expect(search).toBeDisabled();
    expect(status).toBeDisabled();
    expect(pageSize).toBeDisabled();
    expect(retry).toBeDisabled();

    // Programmatic events during cooldown must not start a request storm.
    fireEvent.change(search, { target: { value: 'Dealer' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    fireEvent.change(status, { target: { value: 'pending' } });
    fireEvent.change(pageSize, { target: { value: '50' } });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    expect(listCalls(calls)).toHaveLength(1);

    await waitFor(() => expect(retry).toBeEnabled(), { timeout: 3500 });
    fireEvent.click(retry);
    expect((await screen.findAllByText('Dealer Co')).length).toBeGreaterThan(0);
    expect(listCalls(calls)).toHaveLength(2);
  });

  it('blocks pagination, filtering, sorting and search after a 429 on page change', async () => {
    establish();
    let callsCount = 0;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      callsCount += 1;
      if (callsCount === 2) {
        return errorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': '1' } });
      }
      const url = new URL(call.url, 'http://localhost');
      const page = Number(url.searchParams.get('page') ?? '1');
      const limit = Number(url.searchParams.get('limit') ?? '20');
      return pageEnvelope(manyRows(45).slice((page - 1) * limit, page * limit), {
        page,
        limit,
        total: 45,
      });
    });
    renderPage(client);
    await screen.findAllByText('Dealer 1');
    fireEvent.click(screen.getByRole('button', { name: new RegExp(uz.admin.nextPage) }));
    expect(await screen.findByText(uz.admin.rateLimitedTitle)).toBeInTheDocument();
    expect(listCalls(calls)).toHaveLength(2);
    expect(screen.getByPlaceholderText(uz.admin.searchPlaceholder)).toBeDisabled();
    expect(screen.getByLabelText(uz.admin.statusFilterLabel)).toBeDisabled();
    expect(screen.getByRole('button', { name: /Diler kompaniyasi/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: new RegExp(uz.admin.nextPage) })).toBeDisabled();

    const search = screen.getByPlaceholderText(uz.admin.searchPlaceholder);
    const status = screen.getByLabelText(uz.admin.statusFilterLabel);
    fireEvent.change(search, { target: { value: 'Dealer' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    fireEvent.change(status, { target: { value: 'pending' } });
    fireEvent.click(screen.getByRole('button', { name: /Diler kompaniyasi/ }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    expect(listCalls(calls)).toHaveLength(2);

    const retry = screen.getByRole('button', { name: uz.admin.retry });
    await waitFor(() => expect(retry).toBeEnabled(), { timeout: 3500 });
    fireEvent.click(retry);
    await waitFor(() => expect(listCalls(calls)).toHaveLength(3));
    expect(lastQuery(calls).get('page')).toBe('2');
  });

  it('does not carry a cooldown into a new authenticated session', async () => {
    establish('access-1');
    let listCallsCount = 0;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      listCallsCount += 1;
      if (listCallsCount === 1) {
        return errorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': '60' } });
      }
      return pageEnvelope([companyRow({ name: 'New Session Dealer' })]);
    });
    renderPage(client);
    expect(await screen.findByText(uz.admin.rateLimitedTitle)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: uz.admin.retry })).toBeDisabled();

    await act(async () => {
      sessionStore.clear();
      establish('access-2');
      await Promise.resolve();
    });
    expect((await screen.findAllByText('New Session Dealer')).length).toBeGreaterThan(0);
    expect(listCalls(calls).length).toBeGreaterThanOrEqual(2);
  });

  it('provides an accessible mobile filter disclosure with active count and reset', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pageEnvelope([companyRow()]);
    });
    renderPage(client);
    await screen.findAllByText('Dealer Co');
    const toggle = screen.getByRole('button', { name: uz.admin.filtersToggle });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'admin-filters-panel');
    expect(toggle).toHaveTextContent(uz.admin.filtersToggleShort);
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById('admin-filters-panel')).toHaveClass('is-open');

    fireEvent.change(screen.getByLabelText(uz.admin.statusFilterLabel), {
      target: { value: 'pending' },
    });
    await waitFor(() => expect(lastQuery(calls).get('status')).toBe('pending'));
    const activeToggle = screen.getByRole('button', { name: /faol filtr/ });
    expect(activeToggle).toHaveTextContent('1');
    expect(activeToggle).toHaveAccessibleName(
      `${uz.admin.filtersToggle} (${uz.admin.activeFiltersLabel.replace('{count}', '1')})`,
    );

    fireEvent.click(screen.getByRole('button', { name: uz.admin.resetFilters }));
    await waitFor(() => expect(lastQuery(calls).get('status')).toBeNull());
    const query = lastQuery(calls);
    expect(query.get('page')).toBe('1');
    expect(query.get('limit')).toBe('20');
    expect(query.get('sortBy')).toBe('createdAt');
    expect(query.get('sortOrder')).toBe('desc');
    expect(screen.queryByRole('button', { name: /faol filtr/ })).not.toBeInTheDocument();
  });
});
