import { StrictMode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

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
import { AdminApp } from './AdminApp';
import { AdminHomePage } from './AdminHomePage';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));

const pathname = vi.hoisted(() => ({ current: '/admin' }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => pathname.current,
}));

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const uz = getDictionary('uz');

function authMeResponse(permissions: readonly string[]) {
  return jsonResponse({ data: { id: USER_ID, permissions } });
}

function makeClient(handler: (call: RecordedCall, index: number) => Response | Promise<Response>) {
  const mock = createMockFetch(handler);
  const client = createApiClient({
    baseUrl: '/api/v1',
    session: sessionStore,
    fetchImpl: mock.fetchImpl,
  });
  return { client, calls: mock.calls };
}

function renderAdmin(
  client: ReturnType<typeof makeClient>['client'],
  options: { readonly strict?: boolean } = {},
) {
  const tree = (
    <LocaleProvider>
      <SessionProvider>
        <AdminApp client={client}>
          <AdminHomePage />
        </AdminApp>
      </SessionProvider>
    </LocaleProvider>
  );
  return render(options.strict ? <StrictMode>{tree}</StrictMode> : tree);
}

function establish(token = 'access-1') {
  sessionStore.establish({
    accessToken: token,
    refreshToken: `refresh-${token}`,
    expiresIn: 900,
  });
}

afterEach(() => {
  sessionStore.clear();
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearLogoutIntent();
  clearLogoutFailure();
  document.documentElement.lang = 'uz-Latn';
  pathname.current = '/admin';
  router.push.mockReset();
  router.replace.mockReset();
});

describe('admin authentication and permission states', () => {
  it('redirects a logged-out visitor to login and never fetches admin data', async () => {
    const { client, calls } = makeClient(() => authMeResponse(['dealer:read']));
    renderAdmin(client);

    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith('/login?returnTo=%2Fadmin'),
    );
    expect(calls).toHaveLength(0);
    expect(screen.queryByRole('navigation', { name: uz.admin.navLabel })).not.toBeInTheDocument();
    expect(screen.queryByText(uz.admin.overviewTitle)).not.toBeInTheDocument();
    expect(window.localStorage.length).toBe(0);
  });

  it('shows a loading skeleton until the auth profile resolves without flashing protected UI', async () => {
    establish();
    const gate = deferred<Response>();
    const { client } = makeClient(() => gate.promise);
    renderAdmin(client);

    expect(screen.getByRole('status')).toHaveTextContent(uz.admin.loading);
    expect(screen.queryByRole('heading', { name: uz.admin.overviewTitle })).not.toBeInTheDocument();
    expect(screen.queryByText(uz.admin.capabilitiesTitle)).not.toBeInTheDocument();

    gate.resolve(authMeResponse(['dealer:read', 'dealer:moderate']));
    expect(
      await screen.findByRole('heading', { name: uz.admin.overviewTitle, level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByText(uz.admin.capabilitiesTitle)).toBeInTheDocument();
  });

  it('renders the shell and both capabilities for an authorized administrator', async () => {
    establish();
    const { client, calls } = makeClient(() => authMeResponse(['dealer:read', 'dealer:moderate']));
    renderAdmin(client);

    expect(await screen.findByRole('heading', { name: uz.admin.overviewTitle })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: uz.admin.capabilityReadTitle })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: uz.admin.capabilityModerateTitle }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(uz.admin.capabilityGranted)).toHaveLength(2);
    expect(screen.getByRole('complementary', { name: uz.admin.sidebarLabel })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();

    const meCalls = calls.filter((call) => call.url.endsWith('/auth/me'));
    expect(meCalls).toHaveLength(1);
    expect(meCalls[0]!.headers.get('authorization')).toBe('Bearer access-1');
  });

  it('shows only the read capability and no moderation controls for dealer:read only', async () => {
    establish();
    const { client } = makeClient(() => authMeResponse(['dealer:read']));
    renderAdmin(client);

    expect(await screen.findByText(uz.admin.capabilityReadTitle)).toBeInTheDocument();
    expect(screen.queryByText(uz.admin.capabilityModerateTitle)).not.toBeInTheDocument();
    expect(screen.queryByText(uz.admin.capabilityModerateDescription)).not.toBeInTheDocument();
    expect(screen.queryByText(uz.admin.moderateOnlyTitle)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /moderat/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: uz.admin.navDealers })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: uz.admin.navOverview })).toBeInTheDocument();
  });

  it('shows a restricted-capability experience for dealer:moderate only', async () => {
    establish();
    const { client } = makeClient(() => authMeResponse(['dealer:moderate']));
    renderAdmin(client);

    expect(await screen.findByText(uz.admin.moderateOnlyTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.admin.moderateOnlyDescription)).toBeInTheDocument();
    expect(screen.getByText(uz.admin.capabilityModerateTitle)).toBeInTheDocument();
    expect(screen.queryByText(uz.admin.capabilityReadTitle)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: uz.admin.navDealers })).not.toBeInTheDocument();
    expect(screen.getAllByText(uz.admin.capabilityGranted)).toHaveLength(1);
  });

  it('shows the localized access denied state for authenticated users without admin permissions', async () => {
    establish();
    const { client } = makeClient(() => authMeResponse([]));
    renderAdmin(client);

    expect(
      await screen.findByRole('heading', { name: uz.admin.accessDeniedTitle }),
    ).toBeInTheDocument();
    expect(screen.getByText(uz.admin.accessDeniedDescription)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: uz.admin.backToHome })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('navigation', { name: uz.admin.navLabel })).not.toBeInTheDocument();
    expect(screen.queryByText(uz.admin.overviewTitle)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: uz.admin.logout })).toBeInTheDocument();
  });

  it('treats unknown-only permissions as no admin access', async () => {
    establish();
    const { client } = makeClient(() => authMeResponse(['role:manage']));
    renderAdmin(client);

    expect(
      await screen.findByRole('heading', { name: uz.admin.accessDeniedTitle }),
    ).toBeInTheDocument();
    expect(screen.queryByText(uz.admin.capabilityReadTitle)).not.toBeInTheDocument();
  });

  it('fails closed on malformed auth/me responses and offers retry', async () => {
    establish();
    let callCount = 0;
    const { client } = makeClient(() => {
      callCount += 1;
      if (callCount === 1) {
        return jsonResponse({ data: { id: USER_ID, permissions: 'dealer:read' } });
      }
      return authMeResponse(['dealer:read']);
    });
    const user = userEvent.setup();
    renderAdmin(client);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(uz.admin.errorTitle);
    expect(alert).toHaveTextContent(uz.apiErrors.invalidResponse);
    expect(screen.queryByRole('navigation', { name: uz.admin.navLabel })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: uz.admin.retry }));
    expect(await screen.findByText(uz.admin.capabilityReadTitle)).toBeInTheDocument();
    expect(callCount).toBe(2);
  });

  it('shows a localized API error and recovers after a successful retry', async () => {
    establish();
    let callCount = 0;
    const { client } = makeClient(() => {
      callCount += 1;
      if (callCount === 1) {
        return errorResponse(500, 'INTERNAL_SERVER_ERROR');
      }
      return authMeResponse(['dealer:read', 'dealer:moderate']);
    });
    const user = userEvent.setup();
    renderAdmin(client);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(uz.admin.errorTitle);
    expect(alert).toHaveTextContent(uz.apiErrors.server);
    expect(alert).not.toHaveTextContent('SERVER_DIAGNOSTIC');

    await user.click(screen.getByRole('button', { name: uz.admin.retry }));
    expect(await screen.findByText(uz.admin.capabilityReadTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.admin.capabilityModerateTitle)).toBeInTheDocument();
    expect(callCount).toBe(2);
  });

  it('removes revoked capabilities when authorization is refreshed on focus', async () => {
    establish();
    let callCount = 0;
    const { client } = makeClient(() => {
      callCount += 1;
      return callCount === 1
        ? authMeResponse(['dealer:read', 'dealer:moderate'])
        : authMeResponse(['dealer:read']);
    });
    renderAdmin(client);

    expect(await screen.findByText(uz.admin.capabilityModerateTitle)).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    await waitFor(() =>
      expect(screen.queryByText(uz.admin.capabilityModerateTitle)).not.toBeInTheDocument(),
    );
    expect(screen.getByText(uz.admin.capabilityReadTitle)).toBeInTheDocument();
    expect(callCount).toBeGreaterThanOrEqual(2);
  });

  it('clears the session during logout and redirects with the logged-out reason', async () => {
    establish();
    const { client, calls } = makeClient((call) => {
      if (call.url.endsWith('/auth/logout')) {
        return new Response(null, { status: 204 });
      }
      return authMeResponse(['dealer:read']);
    });
    const user = userEvent.setup();
    renderAdmin(client);

    expect(await screen.findByText(uz.admin.capabilityReadTitle)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: uz.admin.account }));
    await user.click(screen.getByRole('button', { name: uz.admin.logout }));

    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith('/login?returnTo=%2Fadmin&reason=logged-out'),
    );
    expect(sessionStore.getSnapshot().accessToken).toBeNull();
    expect(calls.some((call) => call.url.endsWith('/auth/logout'))).toBe(true);
    expect(screen.queryByRole('navigation', { name: uz.admin.navLabel })).not.toBeInTheDocument();
  });

  it('redirects with session-expired after auth/me and refresh both return 401', async () => {
    establish();
    const { client } = makeClient((call) => {
      if (call.url.endsWith('/auth/refresh')) {
        return errorResponse(401, 'AUTH_INVALID_TOKEN');
      }
      return errorResponse(401, 'AUTH_INVALID_TOKEN');
    });
    renderAdmin(client);

    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        '/login?returnTo=%2Fadmin&reason=session-expired',
      ),
    );
    expect(sessionStore.getSnapshot().accessToken).toBeNull();
    expect(screen.queryByRole('navigation', { name: uz.admin.navLabel })).not.toBeInTheDocument();
  });

  it('ignores a late auth/me response from a previous session', async () => {
    establish('access-old');
    const oldGate = deferred<Response>();
    const { client, calls } = makeClient((call) => {
      const auth = call.headers.get('authorization');
      if (auth === 'Bearer access-old') {
        return oldGate.promise;
      }
      return authMeResponse(['dealer:read', 'dealer:moderate']);
    });
    renderAdmin(client);

    await waitFor(() => expect(calls.length).toBe(1));
    act(() => {
      establish('access-new');
    });

    expect(
      await screen.findByRole('heading', { name: uz.admin.capabilityReadTitle }),
    ).toBeInTheDocument();
    expect(screen.getByText(uz.admin.capabilityModerateTitle)).toBeInTheDocument();

    await act(async () => {
      oldGate.resolve(authMeResponse(['dealer:read']));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByText(uz.admin.capabilityModerateTitle)).toBeInTheDocument();
    });
    expect(screen.queryByText(uz.admin.accessDeniedTitle)).not.toBeInTheDocument();
  });

  it('ignores a late success after logout and redirects', async () => {
    establish();
    const gate = deferred<Response>();
    const { client } = makeClient(() => gate.promise);
    renderAdmin(client);
    await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument());

    act(() => {
      sessionStore.clear();
    });
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        '/login?returnTo=%2Fadmin&reason=session-expired',
      ),
    );

    await act(async () => {
      gate.resolve(authMeResponse(['dealer:read', 'dealer:moderate']));
      await Promise.resolve();
    });
    expect(screen.queryByText(uz.admin.capabilityReadTitle)).not.toBeInTheDocument();
  });

  it('handles unmount during a pending auth/me request without updating state', async () => {
    establish();
    const gate = deferred<Response>();
    const { client } = makeClient(() => gate.promise);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = renderAdmin(client);
    await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument());

    view.unmount();
    await act(async () => {
      gate.resolve(authMeResponse(['dealer:read']));
      await Promise.resolve();
    });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('completes under React Strict Mode effect replay with one deterministic result', async () => {
    establish();
    const gate = deferred<void>();
    const { client, calls } = makeClient(() =>
      gate.promise.then(() => authMeResponse(['dealer:read'])),
    );
    renderAdmin(client, { strict: true });

    expect(screen.getByRole('status')).toBeInTheDocument();
    gate.resolve(undefined);
    expect(
      await screen.findByRole('heading', { name: uz.admin.overviewTitle }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(calls.length).toBeGreaterThanOrEqual(1);
    expect(calls.length).toBeLessThanOrEqual(2);
  });
});

describe('admin shell interaction and localization', () => {
  it('shows only real navigation entries and switches language in place', async () => {
    establish();
    const { client } = makeClient(() => authMeResponse(['dealer:read', 'dealer:moderate']));
    const user = userEvent.setup();
    renderAdmin(client);

    expect(await screen.findByRole('link', { name: uz.admin.navOverview })).toHaveAttribute(
      'href',
      '/admin',
    );
    expect(screen.queryByRole('link', { name: uz.admin.navDealers })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /companies/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'RU' }));
    await waitFor(() => expect(document.documentElement.lang).toBe('ru'));
    expect(
      screen.getByRole('heading', { name: getDictionary('ru').admin.overviewTitle }),
    ).toBeInTheDocument();
    expect(screen.getByText(getDictionary('ru').admin.capabilityReadTitle)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: getDictionary('ru').admin.navOverview })).toBeInTheDocument();
    expect(screen.queryByText(uz.admin.capabilityReadTitle)).not.toBeInTheDocument();

    const ru = getDictionary('ru');
    await user.click(screen.getByRole('button', { name: ru.admin.account }));
    const accountMenu = screen.getByRole('region', { name: ru.admin.accountMenu });
    expect(within(accountMenu).getByText(ru.admin.capabilityReadTitle)).toBeInTheDocument();
    expect(
      within(accountMenu).getByText(ru.admin.capabilityModerateTitle),
    ).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: getDictionary('ru').admin.accountMenu })).not.toBeInTheDocument();
  });

  it('collapses and expands the desktop sidebar while keeping navigation accessible', async () => {
    establish();
    const { client } = makeClient(() => authMeResponse(['dealer:read']));
    const user = userEvent.setup();
    const { container } = renderAdmin(client);

    expect(await screen.findByRole('link', { name: uz.admin.navOverview })).toBeInTheDocument();
    const sidebar = container.querySelector('.admin-sidebar');
    expect(sidebar).not.toHaveClass('is-collapsed');

    await user.click(screen.getByRole('button', { name: uz.admin.collapse }));
    expect(sidebar).toHaveClass('is-collapsed');
    expect(screen.getByRole('button', { name: uz.admin.expand })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: uz.admin.navOverview })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: uz.admin.expand }));
    expect(sidebar).not.toHaveClass('is-collapsed');
  });

  it('opens and closes the mobile navigation drawer, traps focus, and restores focus on Escape', async () => {
    establish();
    const { client } = makeClient(() => authMeResponse(['dealer:read']));
    const user = userEvent.setup();
    renderAdmin(client);

    expect(await screen.findByRole('link', { name: uz.admin.navOverview })).toBeInTheDocument();
    const trigger = screen.getByRole('button', { name: uz.admin.openMenu });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: uz.admin.mobileNavTitle });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByRole('link', { name: uz.admin.navOverview })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: uz.admin.logout })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: uz.admin.closeMenu })).toHaveFocus(),
    );

    await user.tab({ shift: true });
    expect(within(dialog).getByRole('button', { name: uz.admin.logout })).toHaveFocus();

    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: uz.admin.mobileNavTitle })).not.toBeInTheDocument(),
    );
    expect(trigger).toHaveFocus();
    expect(document.body.style.overflow).toBe('');

    await user.click(trigger);
    const reopened = screen.getByRole('dialog', { name: uz.admin.mobileNavTitle });
    await user.click(within(reopened).getByRole('button', { name: uz.admin.closeMenu }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: uz.admin.mobileNavTitle })).not.toBeInTheDocument(),
    );
    expect(trigger).toHaveFocus();
  });

  it('closes the account menu with Escape and restores trigger focus', async () => {
    establish();
    const { client } = makeClient(() => authMeResponse(['dealer:read', 'dealer:moderate']));
    const user = userEvent.setup();
    renderAdmin(client);

    expect(await screen.findByText(uz.admin.capabilityReadTitle)).toBeInTheDocument();
    const trigger = screen.getByRole('button', { name: uz.admin.account });
    await user.click(trigger);
    const accountMenu = screen.getByRole('region', { name: uz.admin.accountMenu });
    expect(accountMenu).toBeInTheDocument();
    expect(within(accountMenu).getByText(uz.admin.capabilityReadTitle)).toBeInTheDocument();
    expect(within(accountMenu).getByText(uz.admin.capabilityModerateTitle)).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(
      screen.queryByRole('region', { name: uz.admin.accountMenu }),
    ).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});

describe('admin profile timeout and session safety', () => {
  it('surfaces a genuine timeout as a recoverable error and recovers on retry', async () => {
    establish();
    let callCount = 0;
    const { client } = makeClient(() => {
      callCount += 1;
      if (callCount === 1) {
        const error = new Error('The request timed out.');
        error.name = 'TimeoutError';
        return Promise.reject(error);
      }
      return authMeResponse(['dealer:read']);
    });
    const user = userEvent.setup();
    renderAdmin(client);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(uz.admin.errorTitle);
    expect(screen.queryByText(uz.admin.capabilityReadTitle)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: uz.admin.retry }));
    expect(await screen.findByText(uz.admin.capabilityReadTitle)).toBeInTheDocument();
    expect(callCount).toBe(2);
  });

  it('ignores a previous session profile after a session change', async () => {
    establish('access-old');
    const oldGate = deferred<Response>();
    const { client } = makeClient((call) => {
      const auth = call.headers.get('authorization');
      if (auth === 'Bearer access-old') {
        return oldGate.promise;
      }
      return authMeResponse(['dealer:read', 'dealer:moderate']);
    });
    renderAdmin(client);

    await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument());
    act(() => {
      establish('access-new');
    });

    expect(
      await screen.findByRole('heading', { name: uz.admin.capabilityModerateTitle }),
    ).toBeInTheDocument();

    await act(async () => {
      oldGate.resolve(authMeResponse(['dealer:read']));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByText(uz.admin.capabilityModerateTitle)).toBeInTheDocument();
    });
  });
});
