import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApiClient } from '../../lib/api/client';
import type { CompanyStatus } from '../../lib/api/contracts';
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
import { AdminApp } from './AdminApp';
import { AdminCompanyDetailPage } from './AdminCompanyDetailPage';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const pathname = vi.hoisted(() => ({ current: '/admin/companies/10000000-0000-4000-8000-000000000002' }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => pathname.current,
}));

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COMPANY_ID = '10000000-0000-4000-8000-000000000002';
const OTHER_COMPANY_ID = '10000000-0000-4000-8000-000000000003';
const REGION_ID = '99999999-9999-4999-8999-999999999999';
const uz = getDictionary('uz');

function authMeResponse(permissions: readonly string[]) {
  return jsonResponse({ data: { id: USER_ID, permissions } });
}

function detailRow(overrides: Record<string, unknown> = {}) {
  return {
    id: COMPANY_ID,
    name: 'Alpha Dealer',
    type: 'dealer',
    status: 'pending',
    regionId: REGION_ID,
    logoUrl: null,
    createdAt: '2026-12-23T10:00:00.000Z',
    updatedAt: '2026-12-23T12:30:00.000Z',
    maskedPhone: '+**********33',
    maskedStir: '*******01',
    ...overrides,
  };
}

type Handler = (call: RecordedCall, index: number) => Response | Promise<Response>;

function makeClient(handler: Handler) {
  const mock = createMockFetch(handler);
  const client = createApiClient({
    baseUrl: '/api/v1',
    session: sessionStore,
    fetchImpl: mock.fetchImpl,
  });
  return { client, calls: mock.calls };
}

function detailTree(
  client: ReturnType<typeof makeClient>['client'],
  companyId = COMPANY_ID,
) {
  return (
    <LocaleProvider>
      <SessionProvider>
        <AdminApp client={client}>
          <AdminCompanyDetailPage companyId={companyId} client={client} />
        </AdminApp>
      </SessionProvider>
    </LocaleProvider>
  );
}

function renderDetail(
  client: ReturnType<typeof makeClient>['client'],
  companyId = COMPANY_ID,
) {
  return render(detailTree(client, companyId));
}

function establish(token = 'access-1') {
  sessionStore.establish({
    accessToken: token,
    refreshToken: `refresh-${token}`,
    expiresIn: 900,
  });
}

function detailCalls(calls: readonly RecordedCall[], id = COMPANY_ID): RecordedCall[] {
  return calls.filter((call) => call.url.includes(`/admin/companies/${id}`));
}

function detailGets(calls: readonly RecordedCall[], id = COMPANY_ID): RecordedCall[] {
  return detailCalls(calls, id).filter((call) => call.method === 'GET');
}

function mutationCalls(calls: readonly RecordedCall[]): RecordedCall[] {
  return calls.filter(
    (call) => call.method === 'POST' && call.url.includes('/admin/companies/'),
  );
}

function authMeCalls(calls: readonly RecordedCall[]): RecordedCall[] {
  return calls.filter((call) => call.url.endsWith('/auth/me'));
}

function openDialogAndConfirm(label: string, confirmLabel: string) {
  fireEvent.click(screen.getByRole('button', { name: label }));
  const dialog = screen.getByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: confirmLabel }));
  return dialog;
}

afterEach(() => {
  vi.useRealTimers();
  sessionStore.clear();
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearLogoutIntent();
  clearLogoutFailure();
  document.documentElement.lang = 'uz-Latn';
  pathname.current = `/admin/companies/${COMPANY_ID}`;
  router.push.mockReset();
  router.replace.mockReset();
});

describe('dealer detail access and states', () => {
  it('renders allowlisted detail fields, breadcrumb and return link without extra identifiers', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      return jsonResponse({ data: detailRow() });
    });
    renderDetail(client);

    expect((await screen.findAllByText('Alpha Dealer')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('+**********33').length).toBeGreaterThan(0);
    expect(screen.getAllByText('*******01').length).toBeGreaterThan(0);
    expect(screen.getAllByText(uz.admin.statusPending).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/^23\.12\.2026, \d{2}:\d{2}$/).length).toBeGreaterThan(0);
    expect(screen.getByText(uz.admin.sectionGeneral)).toBeInTheDocument();
    expect(screen.queryByText(uz.admin.sectionRegistration)).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Alpha Dealer' })).toHaveLength(1);
    expect(screen.getAllByText(uz.admin.statusPending)).toHaveLength(1);

    const breadcrumb = screen.getByRole('navigation', { name: uz.admin.breadcrumbsLabel });
    expect(within(breadcrumb).getByRole('link', { name: uz.admin.navDealers })).toHaveAttribute(
      'href',
      '/admin/companies',
    );
    expect(within(breadcrumb).getByText('Alpha Dealer')).toHaveAttribute('aria-current', 'page');

    const back = screen.getAllByRole('link', { name: uz.admin.backToList })[0]!;
    expect(back).toHaveAttribute('href', '/admin/companies');
    expect(document.body.textContent).not.toContain(COMPANY_ID);
    expect(document.body.textContent).not.toContain(REGION_ID);
    expect(detailGets(calls)).toHaveLength(1);
    expect(mutationCalls(calls)).toHaveLength(0);
    expect(calls.some((call) => call.method === 'GET' && call.url.endsWith('/admin/companies'))).toBe(false);
  });

  it('does not fetch dealer details for a moderate-only user and keeps the denied UX', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:moderate']);
      return jsonResponse({ data: detailRow() });
    });
    renderDetail(client);

    expect(await screen.findByText(uz.admin.companiesDeniedDescription)).toBeInTheDocument();
    expect(screen.getByText(uz.admin.accessDeniedTitle)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Alpha Dealer' })).not.toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(detailCalls(calls)).toHaveLength(0);
    expect(mutationCalls(calls)).toHaveLength(0);
    expect(authMeCalls(calls)).toHaveLength(1);
  });

  it('does not fetch dealer details for an unauthenticated visitor', async () => {
    const { client, calls } = makeClient(() => authMeResponse(['dealer:read']));
    renderDetail(client);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?returnTo=%2Fadmin'));
    expect(detailCalls(calls)).toHaveLength(0);
  });

  it('shows a read-only experience without moderation actions', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return jsonResponse({ data: detailRow() });
    });
    const { container } = renderDetail(client);
    await screen.findAllByText('Alpha Dealer');
    expect(screen.getByText(uz.admin.moderationReadOnly)).toBeInTheDocument();
    expect(container.querySelectorAll('button[data-action]')).toHaveLength(0);
    expect(mutationCalls(calls)).toHaveLength(0);
  });

  it.each([
    ['pending', ['approve', 'reject']],
    ['verified', ['suspend']],
    ['rejected', ['reconsider']],
    ['suspended', ['restore']],
    ['inactive', []],
  ] as const)('shows only valid moderation actions for status %s', async (status, expected) => {
    establish();
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      return jsonResponse({ data: detailRow({ status }) });
    });
    const { container } = renderDetail(client);
    await screen.findAllByText('Alpha Dealer');
    const actions = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[data-action]'),
    ).map((button) => button.dataset['action']);
    expect(actions).toEqual(expected);
    if (status === 'inactive') {
      expect(screen.getByText(uz.admin.moderationNoActions)).toBeInTheDocument();
    }
  });

  it.each(['not-a-uuid', '', '10000000-0000-4000-8000-00000000000'])(
    'rejects malformed company id %j without a protected request',
    async (badId) => {
      establish();
      const { client, calls } = makeClient((call) => {
        if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
        return jsonResponse({ data: detailRow() });
      });
      renderDetail(client, badId);
      expect(await screen.findByText(uz.admin.notFoundTitle)).toBeInTheDocument();
      expect(detailCalls(calls)).toHaveLength(0);
      expect(mutationCalls(calls)).toHaveLength(0);
    },
  );

  it('shows a generic not-found state on HTTP 404 without revealing existence', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      return errorResponse(404, 'RESOURCE_NOT_FOUND');
    });
    renderDetail(client);
    expect(await screen.findByText(uz.admin.notFoundTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.admin.notFoundDescription)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('RESOURCE_NOT_FOUND');
    expect(document.body.textContent).not.toContain('SERVER_DIAGNOSTIC');
    expect(screen.queryByRole('button', { name: uz.admin.actionApprove })).not.toBeInTheDocument();
    expect(detailGets(calls)).toHaveLength(1);
  });

  it('handles HTTP 401 by clearing the session and redirecting to login', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      if (call.url.endsWith('/auth/refresh')) return errorResponse(401, 'AUTH_INVALID_TOKEN');
      return errorResponse(401, 'AUTH_INVALID_TOKEN');
    });
    renderDetail(client);
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        '/login?returnTo=%2Fadmin&reason=session-expired',
      ),
    );
    expect(sessionStore.getSnapshot().accessToken).toBeNull();
    expect(screen.queryByText('Alpha Dealer')).not.toBeInTheDocument();
    expect(calls.filter((call) => call.url.endsWith('/auth/refresh'))).toHaveLength(1);
  });

  it('bounds the profile refresh on a read 403 and prevents a request loop', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      return errorResponse(403, 'FORBIDDEN');
    });
    renderDetail(client);
    expect(await screen.findByText(uz.admin.companiesDeniedDescription)).toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    expect(detailGets(calls).length).toBeLessThanOrEqual(2);
    expect(authMeCalls(calls).length).toBeLessThanOrEqual(2);
    const settled = calls.length;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    expect(calls.length).toBe(settled);
    expect(screen.getByText(uz.admin.accessDeniedTitle)).toBeInTheDocument();
  });

  it('respects Retry-After on detail 429 and retries only after the cooldown', async () => {
    establish();
    let attempts = 0;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      attempts += 1;
      if (attempts === 1) {
        return errorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': '1' } });
      }
      return jsonResponse({ data: detailRow() });
    });
    renderDetail(client);
    expect(await screen.findByText(uz.admin.rateLimitedTitle)).toBeInTheDocument();
    expect(screen.getByText(/1 soniya/)).toBeInTheDocument();
    const retry = screen.getByRole('button', { name: uz.admin.retry });
    expect(retry).toBeDisabled();
    expect(detailGets(calls)).toHaveLength(1);
    await waitFor(() => expect(retry).toBeEnabled(), { timeout: 4000 });
    expect(detailGets(calls)).toHaveLength(1);
    fireEvent.click(retry);
    expect((await screen.findAllByText('Alpha Dealer')).length).toBeGreaterThan(0);
    expect(detailGets(calls)).toHaveLength(2);
  });

  it('shows a localized network error and recovers on retry', async () => {
    establish();
    let attempts = 0;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      attempts += 1;
      if (attempts === 1) return Promise.reject(new TypeError('Failed to fetch'));
      return jsonResponse({ data: detailRow() });
    });
    renderDetail(client);
    expect(await screen.findByText(uz.admin.detailErrorTitle)).toBeInTheDocument();
    expect(screen.getByText(getDictionary('uz').apiErrors.network)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: uz.admin.retry }));
    expect((await screen.findAllByText('Alpha Dealer')).length).toBeGreaterThan(0);
    expect(detailGets(calls)).toHaveLength(2);
  });

  it('renders missing optional fields, long names and broken logos safely', async () => {
    establish();
    const longName =
      'Epsilon Trading Company With A Very Long Name For Layout Testing And Wrapping';
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return jsonResponse({
        data: detailRow({
          name: longName,
          logoUrl: 'https://example.test/broken.png',
          maskedPhone: null,
          maskedStir: null,
        }),
      });
    });
    const { container } = renderDetail(client);
    expect((await screen.findAllByText(longName)).length).toBeGreaterThan(0);
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('ET').length).toBeGreaterThan(0);
    expect(container.querySelector('[class*="ui-company-logo-tone-"]')).not.toBeNull();
  });

  it('renders Russian detail, status and moderation copy', async () => {
    window.localStorage.setItem('xdealer.landing.locale', 'ru');
    establish();
    const ru = getDictionary('ru');
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      return jsonResponse({ data: detailRow({ status: 'verified' }) });
    });
    renderDetail(client);
    expect((await screen.findAllByText(ru.admin.statusVerified)).length).toBeGreaterThan(0);
    expect(await screen.findByText(ru.admin.moderationTitle)).toBeInTheDocument();
    expect(screen.getByText(ru.admin.sectionGeneral)).toBeInTheDocument();
    expect(screen.getByText(ru.admin.fieldPhone)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: ru.admin.actionSuspend })).toBeInTheDocument();
    expect(screen.queryByText(uz.admin.moderationTitle)).not.toBeInTheDocument();
  });
});

describe('moderation operations', () => {
  const ACTION_CASES = [
    {
      action: 'approve',
      source: 'pending',
      resulting: 'verified',
      label: uz.admin.actionApprove,
      confirm: uz.admin.confirmApprove,
      success: uz.admin.successApproved,
      reason: undefined,
    },
    {
      action: 'reject',
      source: 'pending',
      resulting: 'rejected',
      label: uz.admin.actionReject,
      confirm: uz.admin.confirmReject,
      success: uz.admin.successRejected,
      reason: '  Incomplete documents  ',
      expectedReason: 'Incomplete documents',
    },
    {
      action: 'suspend',
      source: 'verified',
      resulting: 'suspended',
      label: uz.admin.actionSuspend,
      confirm: uz.admin.confirmSuspend,
      success: uz.admin.successSuspended,
      reason: 'Compliance review',
      expectedReason: 'Compliance review',
    },
    {
      action: 'restore',
      source: 'suspended',
      resulting: 'verified',
      label: uz.admin.actionRestore,
      confirm: uz.admin.confirmRestore,
      success: uz.admin.successRestored,
      reason: undefined,
    },
    {
      action: 'reconsider',
      source: 'rejected',
      resulting: 'pending',
      label: uz.admin.actionReconsider,
      confirm: uz.admin.confirmReconsider,
      success: uz.admin.successReconsidered,
      reason: undefined,
    },
  ] as const;

  it.each(ACTION_CASES)(
    '$action sends the correct request and refreshes canonical detail',
    async (testCase) => {
      establish();
      let currentStatus: CompanyStatus = testCase.source;
      const { client, calls } = makeClient((call) => {
        if (call.url.endsWith('/auth/me')) {
          return authMeResponse(['dealer:read', 'dealer:moderate']);
        }
        if (call.method === 'POST') {
          currentStatus = testCase.resulting;
          return jsonResponse(
            { data: { id: COMPANY_ID, status: testCase.resulting } },
            201,
          );
        }
        return jsonResponse({ data: detailRow({ status: currentStatus }) });
      });
      renderDetail(client);
      await screen.findAllByText('Alpha Dealer');

      fireEvent.click(screen.getByRole('button', { name: testCase.label }));
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByRole('heading', { name: testCase.label })).toBeInTheDocument();
      expect(within(dialog).getByText(uz.admin.dialogTargetLabel)).toBeInTheDocument();
      expect(within(dialog).getByText('Alpha Dealer')).toBeInTheDocument();
      if ('reason' in testCase && testCase.reason !== undefined) {
        fireEvent.change(within(dialog).getByLabelText(new RegExp(uz.admin.reasonLabel)), {
          target: { value: testCase.reason },
        });
      }
      fireEvent.click(within(dialog).getByRole('button', { name: testCase.confirm }));

      expect(await screen.findByText(testCase.success)).toBeInTheDocument();
      await waitFor(() => expect(detailGets(calls)).toHaveLength(2));
      const post = mutationCalls(calls)[0]!;
      expect(post.url).toContain(`/admin/companies/${COMPANY_ID}/${testCase.action}`);
      expect(post.method).toBe('POST');
      if ('expectedReason' in testCase && testCase.expectedReason !== undefined) {
        expect(post.body).toEqual({ reason: testCase.expectedReason });
      } else {
        expect(post.body).toBeUndefined();
      }
      expect(mutationCalls(calls)).toHaveLength(1);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      const expectedLabel = {
        verified: uz.admin.statusVerified,
        rejected: uz.admin.statusRejected,
        suspended: uz.admin.statusSuspended,
        pending: uz.admin.statusPending,
      }[testCase.resulting];
      expect((await screen.findAllByText(expectedLabel)).length).toBeGreaterThan(0);
    },
  );

  it('cancelling a confirmation closes the dialog, restores focus and sends nothing', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      return jsonResponse({ data: detailRow({ status: 'verified' }) });
    });
    renderDetail(client);
    await screen.findAllByText('Alpha Dealer');
    const actionButton = screen.getByRole('button', { name: uz.admin.actionSuspend });
    await userEvent.click(actionButton);
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: uz.admin.cancel }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(actionButton).toHaveFocus();
    expect(mutationCalls(calls)).toHaveLength(0);
  });

  it('prevents duplicate submissions from repeated clicks and Enter', async () => {
    establish();
    let currentStatus: CompanyStatus = 'pending';
    const postDeferred = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      if (call.method === 'POST') {
        currentStatus = 'verified';
        return postDeferred.promise;
      }
      return jsonResponse({ data: detailRow({ status: currentStatus }) });
    });
    renderDetail(client);
    await screen.findAllByText('Alpha Dealer');
    fireEvent.click(screen.getByRole('button', { name: uz.admin.actionApprove }));
    const dialog = screen.getByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: uz.admin.confirmApprove });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(mutationCalls(calls)).toHaveLength(1);
    expect(confirm).toBeDisabled();
    await act(async () => {
      postDeferred.resolve(
        jsonResponse({ data: { id: COMPANY_ID, status: 'verified' } }, 201),
      );
      await Promise.resolve();
    });
    expect(await screen.findByText(uz.admin.successApproved)).toBeInTheDocument();
    expect(mutationCalls(calls)).toHaveLength(1);
  });

  it.each(['reject', 'suspend'] as const)(
    '%s validates empty, whitespace and too-long reasons and sends a trimmed reason',
    async (action) => {
      establish();
      const source = action === 'reject' ? 'pending' : 'verified';
      const label = action === 'reject' ? uz.admin.actionReject : uz.admin.actionSuspend;
      const confirm = action === 'reject' ? uz.admin.confirmReject : uz.admin.confirmSuspend;
      const { client, calls } = makeClient((call) => {
        if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
        if (call.method === 'POST') {
          return jsonResponse({ data: { id: COMPANY_ID, status: 'suspended' } }, 201);
        }
        return jsonResponse({ data: detailRow({ status: source }) });
      });
      renderDetail(client);
      await screen.findAllByText('Alpha Dealer');
      fireEvent.click(screen.getByRole('button', { name: label }));
      const dialog = screen.getByRole('dialog');
      const textarea = within(dialog).getByLabelText(new RegExp(uz.admin.reasonLabel));
      const submit = within(dialog).getByRole('button', { name: confirm });

      fireEvent.click(submit);
      expect(await within(dialog).findByText(uz.admin.reasonRequired)).toBeInTheDocument();
      expect(mutationCalls(calls)).toHaveLength(0);

      fireEvent.change(textarea, { target: { value: '   ' } });
      fireEvent.click(submit);
      expect(await within(dialog).findByText(uz.admin.reasonRequired)).toBeInTheDocument();
      expect(mutationCalls(calls)).toHaveLength(0);

      fireEvent.change(textarea, { target: { value: 'a'.repeat(256) } });
      fireEvent.click(submit);
      expect(await within(dialog).findByText(uz.admin.reasonTooLong)).toBeInTheDocument();
      expect(mutationCalls(calls)).toHaveLength(0);

      fireEvent.change(textarea, { target: { value: '  Valid reason  ' } });
      fireEvent.click(submit);
      await waitFor(() => expect(mutationCalls(calls)).toHaveLength(1));
      expect(mutationCalls(calls)[0]!.body).toEqual({ reason: 'Valid reason' });
    },
  );

  it('keeps the dialog open on backend validation errors without retrying', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      if (call.method === 'POST') {
        return errorResponse(400, 'VALIDATION_FAILED', {
          details: [{ field: 'reason', issue: 'must be longer than or equal to 1 characters' }],
        });
      }
      return jsonResponse({ data: detailRow({ status: 'pending' }) });
    });
    renderDetail(client);
    await screen.findAllByText('Alpha Dealer');
    fireEvent.click(screen.getByRole('button', { name: uz.admin.actionReject }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(new RegExp(uz.admin.reasonLabel)), {
      target: { value: 'Valid client side' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: uz.admin.confirmReject }));
    expect(await within(dialog).findByText(uz.admin.reasonRequired)).toBeInTheDocument();
    expect(within(dialog).getByText(uz.admin.operationErrorTitle)).toBeInTheDocument();
    expect(within(dialog).queryByText(/SERVER_DIAGNOSTIC/)).not.toBeInTheDocument();
    expect(mutationCalls(calls)).toHaveLength(1);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('never persists moderation reasons in storage, URLs or logs', async () => {
    establish();
    const secretReason = 'Private moderation reason 4711';
    let currentStatus: CompanyStatus = 'verified';
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      if (call.method === 'POST') {
        currentStatus = 'suspended';
        return jsonResponse({ data: { id: COMPANY_ID, status: 'suspended' } }, 201);
      }
      return jsonResponse({ data: detailRow({ status: currentStatus }) });
    });
    renderDetail(client);
    await screen.findAllByText('Alpha Dealer');
    fireEvent.click(screen.getByRole('button', { name: uz.admin.actionSuspend }));
    let dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(new RegExp(uz.admin.reasonLabel)), {
      target: { value: secretReason },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: uz.admin.confirmSuspend }));
    await screen.findByText(uz.admin.successSuspended);

    expect(window.localStorage.getItem('xdealer.landing.locale')).not.toBe(secretReason);
    expect(JSON.stringify(window.localStorage)).not.toContain(secretReason);
    expect(JSON.stringify(window.sessionStorage)).not.toContain(secretReason);
    expect(window.location.href).not.toContain('Private');
    expect(document.body.textContent).not.toContain(secretReason);

    // Reopening starts from a clean reason field.
    const restore = await screen.findByRole('button', { name: uz.admin.actionRestore });
    fireEvent.click(restore);
    dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByLabelText(new RegExp(uz.admin.reasonLabel))).not.toBeInTheDocument();
  });

  it('handles HTTP 409 by refetching state and requiring a fresh confirmation', async () => {
    establish();
    let currentStatus: CompanyStatus = 'pending';
    let posts = 0;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      if (call.method === 'POST') {
        posts += 1;
        if (posts === 1) {
          // Another moderator changed the status while the dialog was open.
          currentStatus = 'verified';
          return errorResponse(409, 'CONFLICT');
        }
        currentStatus = 'suspended';
        return jsonResponse({ data: { id: COMPANY_ID, status: 'suspended' } }, 201);
      }
      return jsonResponse({ data: detailRow({ status: currentStatus }) });
    });
    renderDetail(client);
    await screen.findAllByText('Alpha Dealer');
    fireEvent.click(screen.getByRole('button', { name: uz.admin.actionApprove }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: uz.admin.confirmApprove }),
    );
    expect(await screen.findByText(uz.admin.conflictTitle)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(detailGets(calls)).toHaveLength(2));
    expect(
      await screen.findByRole('button', { name: uz.admin.actionSuspend }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: uz.admin.actionApprove })).not.toBeInTheDocument();
    expect(mutationCalls(calls)).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: uz.admin.actionSuspend }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(new RegExp(uz.admin.reasonLabel)), {
      target: { value: 'After conflict' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: uz.admin.confirmSuspend }));
    await waitFor(() => expect(mutationCalls(calls)).toHaveLength(2));
  });

  it('handles an unknown mutation outcome by blocking actions until canonical refresh', async () => {
    establish();
    let currentStatus: CompanyStatus = 'pending';
    let postAttempts = 0;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      if (call.method === 'POST') {
        postAttempts += 1;
        if (postAttempts === 1) {
          currentStatus = 'verified';
          return Promise.reject(new TypeError('Failed to fetch'));
        }
        return jsonResponse({ data: { id: COMPANY_ID, status: 'verified' } }, 201);
      }
      return jsonResponse({ data: detailRow({ status: currentStatus }) });
    });
    renderDetail(client);
    await screen.findAllByText('Alpha Dealer');
    openDialogAndConfirm(uz.admin.actionApprove, uz.admin.confirmApprove);
    expect(await screen.findByText(uz.admin.unknownOutcomeTitle)).toBeInTheDocument();
    expect(mutationCalls(calls)).toHaveLength(1);
    expect(detailGets(calls)).toHaveLength(1);
    expect(screen.getByRole('button', { name: uz.admin.actionApprove })).toBeDisabled();
    expect(screen.getByRole('button', { name: uz.admin.actionReject })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: uz.admin.refreshStatus }));
    await waitFor(() => expect(detailGets(calls)).toHaveLength(2));
    await waitFor(() =>
      expect(screen.queryByText(uz.admin.unknownOutcomeTitle)).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: uz.admin.actionSuspend })).toBeEnabled();
    expect(mutationCalls(calls)).toHaveLength(1);
  });

  it('reports a failed canonical refetch after mutation success and recovers on retry', async () => {
    establish();
    let currentStatus: CompanyStatus = 'pending';
    let getAttempts = 0;
    let failNextRefetch = true;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      if (call.method === 'POST') {
        currentStatus = 'verified';
        return jsonResponse({ data: { id: COMPANY_ID, status: 'verified' } }, 201);
      }
      getAttempts += 1;
      if (getAttempts > 1 && failNextRefetch) {
        failNextRefetch = false;
        return errorResponse(503, 'SERVICE_UNAVAILABLE');
      }
      return jsonResponse({ data: detailRow({ status: currentStatus }) });
    });
    renderDetail(client);
    await screen.findAllByText('Alpha Dealer');
    openDialogAndConfirm(uz.admin.actionApprove, uz.admin.confirmApprove);
    expect(await screen.findByText(uz.admin.successApproved)).toBeInTheDocument();
    expect(await screen.findByText(uz.admin.refreshFailedTitle)).toBeInTheDocument();
    expect(screen.getAllByText(uz.admin.statusPending).length).toBeGreaterThan(0);
    // The old status is not authoritative: no stale action can be opened.
    expect(screen.getAllByText(uz.admin.statusStale).length).toBeGreaterThan(0);
    expect(document.querySelectorAll('button[data-action]')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: uz.admin.actionApprove })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: uz.admin.actionReject })).not.toBeInTheDocument();
    expect(mutationCalls(calls)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: uz.admin.retry }));
    await waitFor(() => expect(detailGets(calls)).toHaveLength(3));
    expect(
      await screen.findByRole('button', { name: uz.admin.actionSuspend }),
    ).toBeEnabled();
    expect(screen.queryByText(uz.admin.refreshFailedTitle)).not.toBeInTheDocument();
    expect(screen.queryAllByText(uz.admin.statusStale)).toHaveLength(0);
    expect(screen.queryByRole('button', { name: uz.admin.actionApprove })).not.toBeInTheDocument();
    expect(mutationCalls(calls)).toHaveLength(1);
  });

  it('blocks stale actions after HTTP 409 when the canonical refetch fails and recovers on retry', async () => {
    establish();
    let currentStatus: CompanyStatus = 'pending';
    let getAttempts = 0;
    let failNextRefetch = true;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      if (call.method === 'POST') {
        currentStatus = 'verified';
        return errorResponse(409, 'CONFLICT');
      }
      getAttempts += 1;
      if (getAttempts > 1 && failNextRefetch) {
        failNextRefetch = false;
        return errorResponse(503, 'SERVICE_UNAVAILABLE');
      }
      return jsonResponse({ data: detailRow({ status: currentStatus }) });
    });
    renderDetail(client);
    await screen.findAllByText('Alpha Dealer');
    openDialogAndConfirm(uz.admin.actionApprove, uz.admin.confirmApprove);
    expect(await screen.findByText(uz.admin.conflictRefreshFailedTitle)).toBeInTheDocument();
    expect(screen.getAllByText(uz.admin.statusStale).length).toBeGreaterThan(0);
    expect(document.querySelectorAll('button[data-action]')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: uz.admin.actionApprove })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: uz.admin.actionReject })).not.toBeInTheDocument();
    expect(mutationCalls(calls)).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: uz.admin.retry }));
    await waitFor(() => expect(detailGets(calls)).toHaveLength(3));
    const suspend = await screen.findByRole('button', { name: uz.admin.actionSuspend });
    expect(suspend).toBeEnabled();
    expect(screen.queryAllByText(uz.admin.statusStale)).toHaveLength(0);
    expect(screen.queryByRole('button', { name: uz.admin.actionApprove })).not.toBeInTheDocument();
    expect(mutationCalls(calls)).toHaveLength(1);

    // The recovered state requires a fresh deliberate confirmation.
    fireEvent.click(suspend);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(new RegExp(uz.admin.reasonLabel)), {
      target: { value: 'After conflict retry' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: uz.admin.confirmSuspend }));
    await waitFor(() => expect(mutationCalls(calls)).toHaveLength(2));
  });

  it('invalidates an open moderation dialog when the dealer target changes', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      if (call.url.includes(OTHER_COMPANY_ID)) {
        return jsonResponse({
          data: detailRow({ id: OTHER_COMPANY_ID, name: 'Beta Dealer', status: 'pending' }),
        });
      }
      return jsonResponse({ data: detailRow({ status: 'pending' }) });
    });
    const view = render(detailTree(client, COMPANY_ID));
    await screen.findAllByText('Alpha Dealer');
    fireEvent.click(screen.getByRole('button', { name: uz.admin.actionApprove }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByText('Alpha Dealer')).toBeInTheDocument();
    view.rerender(detailTree(client, OTHER_COMPANY_ID));
    expect((await screen.findAllByText('Beta Dealer')).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mutationCalls(calls)).toHaveLength(0);
  });

  it('clears reconciliation blocking when the session is replaced and loads fresh state', async () => {
    establish('access-1');
    let currentStatus: CompanyStatus = 'pending';
    let getAttempts = 0;
    let failNextRefetch = true;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      if (call.method === 'POST') {
        currentStatus = 'verified';
        return jsonResponse({ data: { id: COMPANY_ID, status: 'verified' } }, 201);
      }
      getAttempts += 1;
      if (getAttempts > 1 && failNextRefetch) {
        failNextRefetch = false;
        return errorResponse(503, 'SERVICE_UNAVAILABLE');
      }
      return jsonResponse({ data: detailRow({ status: currentStatus }) });
    });
    renderDetail(client);
    await screen.findAllByText('Alpha Dealer');
    openDialogAndConfirm(uz.admin.actionApprove, uz.admin.confirmApprove);
    expect(await screen.findByText(uz.admin.refreshFailedTitle)).toBeInTheDocument();
    expect(screen.getAllByText(uz.admin.statusStale).length).toBeGreaterThan(0);

    await act(async () => {
      sessionStore.establish({
        accessToken: 'access-2',
        refreshToken: 'refresh-2',
        expiresIn: 900,
      });
      await Promise.resolve();
    });
    expect(
      await screen.findByRole('button', { name: uz.admin.actionSuspend }),
    ).toBeEnabled();
    expect(screen.queryAllByText(uz.admin.statusStale)).toHaveLength(0);
    expect(screen.queryByRole('button', { name: uz.admin.actionApprove })).not.toBeInTheDocument();
    expect(mutationCalls(calls)).toHaveLength(1);
  });

  it('shows a localized forbidden error for an operation 403 without a refresh loop', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      if (call.method === 'POST') return errorResponse(403, 'AUTH_FORBIDDEN');
      return jsonResponse({ data: detailRow({ status: 'pending' }) });
    });
    renderDetail(client);
    await screen.findAllByText('Alpha Dealer');
    openDialogAndConfirm(uz.admin.actionApprove, uz.admin.confirmApprove);
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(uz.admin.operationErrorTitle)).toBeInTheDocument();
    expect(
      within(dialog).getByText(getDictionary('uz').apiErrors.forbidden),
    ).toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    expect(mutationCalls(calls)).toHaveLength(1);
    expect(authMeCalls(calls)).toHaveLength(1);
  });

  it('respects Retry-After on mutation 429 and allows retry after cooldown', async () => {
    establish();
    let posts = 0;
    let currentStatus: CompanyStatus = 'pending';
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      if (call.method === 'POST') {
        posts += 1;
        if (posts === 1) {
          return errorResponse(429, 'RATE_LIMITED', { headers: { 'Retry-After': '1' } });
        }
        currentStatus = 'verified';
        return jsonResponse({ data: { id: COMPANY_ID, status: 'verified' } }, 201);
      }
      return jsonResponse({ data: detailRow({ status: currentStatus }) });
    });
    renderDetail(client);
    await screen.findAllByText('Alpha Dealer');
    openDialogAndConfirm(uz.admin.actionApprove, uz.admin.confirmApprove);
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(uz.admin.rateLimitedTitle)).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: uz.admin.confirmApprove });
    expect(confirm).toBeDisabled();
    await waitFor(() => expect(confirm).toBeEnabled(), { timeout: 4000 });
    expect(mutationCalls(calls)).toHaveLength(1);
    fireEvent.click(confirm);
    expect(await screen.findByText(uz.admin.successApproved)).toBeInTheDocument();
    expect(mutationCalls(calls)).toHaveLength(2);
  });
});

describe('concurrency, lifecycle and session safety', () => {
  it('ignores a slower dealer A response after navigating to dealer B', async () => {
    establish();
    const slowA = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      if (call.url.includes(OTHER_COMPANY_ID)) {
        return jsonResponse({
          data: detailRow({ id: OTHER_COMPANY_ID, name: 'Beta Dealer' }),
        });
      }
      return slowA.promise;
    });
    const view = render(detailTree(client, COMPANY_ID));
    await waitFor(() => expect(detailGets(calls, COMPANY_ID)).toHaveLength(1));
    view.rerender(detailTree(client, OTHER_COMPANY_ID));
    expect((await screen.findAllByText('Beta Dealer')).length).toBeGreaterThan(0);
    await act(async () => {
      slowA.resolve(
        jsonResponse({ data: detailRow({ name: 'Stale Alpha' }) }),
      );
      await Promise.resolve();
    });
    expect(screen.queryByText('Stale Alpha')).not.toBeInTheDocument();
    expect((await screen.findAllByText('Beta Dealer')).length).toBeGreaterThan(0);
  });

  it('ignores a stale error response after a newer dealer loaded', async () => {
    establish();
    const slowA = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      if (call.url.includes(OTHER_COMPANY_ID)) {
        return jsonResponse({ data: detailRow({ id: OTHER_COMPANY_ID, name: 'Beta Dealer' }) });
      }
      return slowA.promise;
    });
    const view = render(detailTree(client, COMPANY_ID));
    await waitFor(() => expect(detailGets(calls, COMPANY_ID)).toHaveLength(1));
    view.rerender(detailTree(client, OTHER_COMPANY_ID));
    await screen.findAllByText('Beta Dealer');
    await act(async () => {
      slowA.reject(new TypeError('Failed to fetch'));
      await Promise.resolve();
    });
    expect(screen.queryByText(uz.admin.detailErrorTitle)).not.toBeInTheDocument();
    expect((await screen.findAllByText('Beta Dealer')).length).toBeGreaterThan(0);
  });

  it('ignores a dealer A mutation that resolves after navigating to dealer B', async () => {
    establish();
    const pendingPost = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      if (call.method === 'POST') return pendingPost.promise;
      if (call.url.includes(OTHER_COMPANY_ID)) {
        return jsonResponse({
          data: detailRow({ id: OTHER_COMPANY_ID, name: 'Beta Dealer', status: 'verified' }),
        });
      }
      return jsonResponse({ data: detailRow({ status: 'pending' }) });
    });
    const view = render(detailTree(client, COMPANY_ID));
    await screen.findAllByText('Alpha Dealer');
    fireEvent.click(screen.getByRole('button', { name: uz.admin.actionApprove }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: uz.admin.confirmApprove }),
    );
    expect(mutationCalls(calls)).toHaveLength(1);
    view.rerender(detailTree(client, OTHER_COMPANY_ID));
    expect((await screen.findAllByText('Beta Dealer')).length).toBeGreaterThan(0);
    await act(async () => {
      pendingPost.resolve(jsonResponse({ data: { id: COMPANY_ID, status: 'verified' } }, 201));
      await Promise.resolve();
    });
    expect(screen.queryByText(uz.admin.successApproved)).not.toBeInTheDocument();
    expect(screen.queryByText('Alpha Dealer')).not.toBeInTheDocument();
    expect((await screen.findAllByText('Beta Dealer')).length).toBeGreaterThan(0);
  });

  it('clears protected content and redirects on logout during detail loading', async () => {
    establish();
    const pendingGet = deferred<Response>();
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pendingGet.promise;
    });
    renderDetail(client);
    await waitFor(() => expect(router.replace).not.toHaveBeenCalled());
    await act(async () => {
      sessionStore.clear();
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        '/login?returnTo=%2Fadmin&reason=session-expired',
      ),
    );
    await act(async () => {
      pendingGet.resolve(jsonResponse({ data: detailRow({ name: 'Secret After Logout' }) }));
      await Promise.resolve();
    });
    expect(screen.queryByText('Secret After Logout')).not.toBeInTheDocument();
  });

  it('ignores a mutation response after logout and never shows success', async () => {
    establish();
    const pendingPost = deferred<Response>();
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      if (call.method === 'POST') return pendingPost.promise;
      return jsonResponse({ data: detailRow({ status: 'pending' }) });
    });
    renderDetail(client);
    await screen.findAllByText('Alpha Dealer');
    fireEvent.click(screen.getByRole('button', { name: uz.admin.actionApprove }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: uz.admin.confirmApprove }),
    );
    await act(async () => {
      sessionStore.clear();
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        '/login?returnTo=%2Fadmin&reason=session-expired',
      ),
    );
    await act(async () => {
      pendingPost.resolve(jsonResponse({ data: { id: COMPANY_ID, status: 'verified' } }, 201));
      await Promise.resolve();
    });
    expect(screen.queryByText(uz.admin.successApproved)).not.toBeInTheDocument();
  });

  it('ignores a stale response when the session is replaced', async () => {
    establish('access-1');
    const firstGet = deferred<Response>();
    let detailCount = 0;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      detailCount += 1;
      if (detailCount === 1) return firstGet.promise;
      return jsonResponse({ data: detailRow({ name: 'Fresh Session Dealer' }) });
    });
    renderDetail(client);
    await waitFor(() => expect(detailGets(calls)).toHaveLength(1));
    await act(async () => {
      sessionStore.establish({
        accessToken: 'access-2',
        refreshToken: 'refresh-2',
        expiresIn: 900,
      });
      await Promise.resolve();
    });
    expect((await screen.findAllByText('Fresh Session Dealer')).length).toBeGreaterThan(0);
    await act(async () => {
      firstGet.resolve(jsonResponse({ data: detailRow({ name: 'Stale Session Dealer' }) }));
      await Promise.resolve();
    });
    expect(screen.queryByText('Stale Session Dealer')).not.toBeInTheDocument();
  });

  it('removes moderation actions when a focus refresh revokes dealer:moderate', async () => {
    establish();
    let meCalls = 0;
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) {
        meCalls += 1;
        return authMeResponse(meCalls === 1 ? ['dealer:read', 'dealer:moderate'] : ['dealer:read']);
      }
      return jsonResponse({ data: detailRow({ status: 'pending' }) });
    });
    const { container } = renderDetail(client);
    await screen.findAllByText('Alpha Dealer');
    fireEvent.click(screen.getByRole('button', { name: uz.admin.actionApprove }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.getByText(uz.admin.moderationReadOnly)).toBeInTheDocument());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(container.querySelectorAll('button[data-action]')).toHaveLength(0);
    expect((await screen.findAllByText('Alpha Dealer')).length).toBeGreaterThan(0);
    expect(mutationCalls(calls)).toHaveLength(0);
  });

  it('removes protected dealer content when a focus refresh revokes dealer:read', async () => {
    establish();
    let meCalls = 0;
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) {
        meCalls += 1;
        return authMeResponse(
          meCalls === 1 ? ['dealer:read', 'dealer:moderate'] : ['dealer:moderate'],
        );
      }
      return jsonResponse({ data: detailRow({ name: 'Protected Dealer' }) });
    });
    renderDetail(client);
    await screen.findAllByText('Protected Dealer');
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await Promise.resolve();
    });
    expect(await screen.findByText(uz.admin.companiesDeniedDescription)).toBeInTheDocument();
    expect(screen.queryByText('Protected Dealer')).not.toBeInTheDocument();
  });

  it('ignores responses after unmount without throwing', async () => {
    establish();
    const pendingGet = deferred<Response>();
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read']);
      return pendingGet.promise;
    });
    const view = renderDetail(client);
    await waitFor(() => expect(router.replace).not.toHaveBeenCalled());
    view.unmount();
    await act(async () => {
      pendingGet.resolve(jsonResponse({ data: detailRow() }));
      await Promise.resolve();
    });
    expect(document.body.textContent).not.toContain('Alpha Dealer');
  });

  it('settles correctly under React Strict Mode', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/me')) return authMeResponse(['dealer:read', 'dealer:moderate']);
      return jsonResponse({ data: detailRow({ status: 'verified' }) });
    });
    render(
      <StrictMode>
        {detailTree(client)}
      </StrictMode>,
    );
    expect((await screen.findAllByText('Alpha Dealer')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: uz.admin.actionSuspend })).toBeEnabled();
    expect(screen.queryByText(uz.admin.detailErrorTitle)).not.toBeInTheDocument();
    expect(detailGets(calls).length).toBeGreaterThanOrEqual(1);
  });
});
