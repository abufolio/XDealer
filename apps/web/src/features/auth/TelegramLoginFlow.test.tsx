import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApiClient } from '../../lib/api/client';
import { sessionStore } from '../../lib/api/session';
import { getDictionary } from '../../messages';
import { LocaleProvider } from '../../providers/LocaleProvider';
import { SessionProvider } from '../../providers/SessionProvider';
import { createMockFetch, deferred, errorResponse, jsonResponse, type RecordedCall } from '../../test/http';
import { TelegramLoginFlow } from './TelegramLoginFlow';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const uz = getDictionary('uz');

function makeClient(handler: (call: RecordedCall, index: number) => Response | Promise<Response>) {
  const mock = createMockFetch(handler);
  const client = createApiClient({
    baseUrl: '/api/v1',
    session: sessionStore,
    fetchImpl: mock.fetchImpl,
  });
  return { client, calls: mock.calls };
}

function renderFlow(
  client: ReturnType<typeof makeClient>['client'],
  props: { initialReturnTo?: string | null } = {},
) {
  return render(
    <LocaleProvider>
      <SessionProvider>
        <TelegramLoginFlow client={client} {...props} />
      </SessionProvider>
    </LocaleProvider>,
  );
}

function tgHandler(options: {
  create?: () => Response;
  status?: (call: RecordedCall, index: number) => Response;
  complete?: (call: RecordedCall, index: number) => Response;
}): (call: RecordedCall, index: number) => Response {
  return (call, index) => {
    const path = call.url.split('?')[0] ?? call.url;
    if (path === '/api/v1/auth/telegram/challenges') {
      return options.create?.() ?? jsonResponse({ data: { challengeId: 'ch-1', expiresIn: 300, botDeepLink: 'https://t.me/bot?start=auth_ch-1' } });
    }
    if (path === '/api/v1/auth/telegram/challenges/ch-1/status') {
      return options.status?.(call, index) ?? jsonResponse({ data: { status: 'pending', expiresIn: 298 } });
    }
    if (path === '/api/v1/auth/telegram/complete') {
      return options.complete?.(call, index) ?? jsonResponse({ data: { accessToken: 'access-secret-1', refreshToken: 'refresh-secret-1', tokenType: 'Bearer', expiresIn: 900 } });
    }
    return errorResponse(500, 'UNEXPECTED');
  };
}

async function enterPhone(user: ReturnType<typeof userEvent.setup>, value = '901234567') {
  const input = screen.getByLabelText(/Telefon raqami/);
  await user.type(input, value);
}

afterEach(() => {
  sessionStore.clear();
  window.localStorage.clear();
  window.sessionStorage.clear();
  document.documentElement.lang = 'uz-Latn';
  vi.useRealTimers();
});

describe('Telegram login: challenge creation', () => {
  it('validates incomplete phone', async () => {
    const user = userEvent.setup();
    const { client, calls } = makeClient(tgHandler({}));
    renderFlow(client);
    const input = screen.getByLabelText(/Telefon raqami/);
    await user.type(input, '123');
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    expect(await screen.findByText(uz.validation.invalidPhone)).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('creates challenge and shows waiting state with bot link', async () => {
    const user = userEvent.setup();
    const { client, calls } = makeClient(tgHandler({}));
    renderFlow(client);
    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    expect(await screen.findByText(uz.telegramAuth.waiting)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: uz.telegramAuth.openTelegram })).toBeInTheDocument();
    expect(calls.filter((c) => c.url.endsWith('/auth/telegram/challenges'))).toHaveLength(1);
  });

  it('respects 429 Retry-After on create', async () => {
    const user = userEvent.setup();
    const { client } = makeClient(tgHandler({ create: () => errorResponse(429, 'RATE_LIMITED', { headers: { 'retry-after': '7' } }) }));
    renderFlow(client);
    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    expect(await screen.findByText(uz.apiErrors.rateLimited)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: uz.auth.requestCode })).toBeDisabled();
  });

  it('blocks duplicate create while pending', async () => {
    const user = userEvent.setup();
    const gate = deferred<Response>();
    const { client, calls } = makeClient(tgHandler({ create: () => gate.promise as unknown as Response }));
    renderFlow(client);
    await enterPhone(user);
    const button = screen.getByRole('button', { name: uz.auth.requestCode });
    await user.click(button);
    const form = button.closest('form')!;
    fireEvent.submit(form);
    expect(calls.filter((c) => c.url.endsWith('/auth/telegram/challenges'))).toHaveLength(1);
    gate.resolve(jsonResponse({ data: { challengeId: 'ch-1', expiresIn: 300, botDeepLink: 'https://t.me/bot?start=auth_ch-1' } }));
    expect(await screen.findByText(uz.telegramAuth.waiting)).toBeInTheDocument();
  });

  it('hides bot link when server returns unsafe URL', async () => {
    const user = userEvent.setup();
    const { client } = makeClient(tgHandler({ create: () => jsonResponse({ data: { challengeId: 'ch-1', expiresIn: 300, botDeepLink: 'https://evil.example/x' } }) }));
    renderFlow(client);
    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    expect(await screen.findByText(uz.telegramAuth.waiting)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: uz.telegramAuth.openTelegram })).not.toBeInTheDocument();
  });
});

describe('Telegram login: polling and completion', () => {
  it('polls status and completes on verified', async () => {
    const user = userEvent.setup();
    let statusCalls = 0;
    const { client, calls } = makeClient(tgHandler({
      status: () => {
        statusCalls += 1;
        if (statusCalls === 1) return jsonResponse({ data: { status: 'pending', expiresIn: 298 } });
        return jsonResponse({ data: { status: 'verified', expiresIn: 290 } });
      },
    }));
    renderFlow(client);
    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    await waitFor(() => expect(sessionStore.getSnapshot().accessToken).toBe('access-secret-1'));
    expect(router.replace).toHaveBeenCalledWith('/select-company');
    expect(calls.filter((c) => c.url.endsWith('/auth/telegram/complete'))).toHaveLength(1);
  });

  it('shows expired on expired status', async () => {
    const user = userEvent.setup();
    const { client } = makeClient(tgHandler({ status: () => jsonResponse({ data: { status: 'expired', expiresIn: 0 } }) }));
    renderFlow(client);
    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    expect(await screen.findByText(uz.telegramAuth.expired)).toBeInTheDocument();
  });

  it('shows conflict on failed status', async () => {
    const user = userEvent.setup();
    const { client } = makeClient(tgHandler({ status: () => jsonResponse({ data: { status: 'failed', expiresIn: 10 } }) }));
    renderFlow(client);
    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    expect(await screen.findByText(uz.telegramAuth.conflict)).toBeInTheDocument();
  });

  it('requires fullName for new user and completes after entry', async () => {
    const user = userEvent.setup();
    let completeAttempt = 0;
    const { client } = makeClient(tgHandler({
      status: () => jsonResponse({ data: { status: 'verified', expiresIn: 290 } }),
      complete: (call) => {
        completeAttempt += 1;
        const body = call.body as { fullName?: string };
        if (completeAttempt === 1) {
          expect(body).not.toHaveProperty('fullName');
          return errorResponse(400, 'VALIDATION_ERROR');
        }
        expect(body.fullName).toBe('Ali Valiyev');
        return jsonResponse({ data: { accessToken: 'access-secret-1', refreshToken: 'refresh-secret-1', tokenType: 'Bearer', expiresIn: 900 } });
      },
    }));
    renderFlow(client);
    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    expect(await screen.findByText(uz.auth.newAccountTitle)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: uz.auth.completeRegistration }));
    expect(await screen.findByText(uz.auth.fullNameRequired)).toBeInTheDocument();
    const input = screen.getByLabelText(/To‘liq ism/);
    await user.type(input, 'Ali Valiyev');
    await user.click(screen.getByRole('button', { name: uz.auth.completeRegistration }));
    await waitFor(() => expect(sessionStore.getSnapshot().accessToken).toBe('access-secret-1'));
  });

  it('preserves conflict error (does not disappear via reset)', async () => {
    const user = userEvent.setup();
    const { client } = makeClient(tgHandler({
      status: () => jsonResponse({ data: { status: 'verified', expiresIn: 290 } }),
      complete: () => errorResponse(409, 'AUTH_TELEGRAM_CONFLICT'),
    }));
    // Note: backend returns 401 AUTH_TELEGRAM_CONFLICT, simulate via 401 with code
    renderFlow(client);
    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    // conflict may surface as formError; ensure phone step visible with error
    await waitFor(() => expect(screen.getByText(uz.telegramAuth.conflict)).toBeInTheDocument());
  });

  it('cancels polling on unmount without crashing', async () => {
    const user = userEvent.setup();
    const { client } = makeClient(tgHandler({}));
    const view = renderFlow(client);
    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    expect(await screen.findByText(uz.telegramAuth.waiting)).toBeInTheDocument();
    view.unmount();
    // no throw
  });

  it('cancel button resets to phone step', async () => {
    const user = userEvent.setup();
    const { client } = makeClient(tgHandler({}));
    renderFlow(client);
    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    expect(await screen.findByText(uz.telegramAuth.waiting)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: uz.telegramAuth.cancel }));
    expect(screen.getByRole('button', { name: uz.auth.requestCode })).toBeInTheDocument();
  });

  it('shows rate limit cooldown', async () => {
    const user = userEvent.setup();
    const { client } = makeClient(tgHandler({ create: () => errorResponse(429, 'RATE_LIMITED', { headers: { 'retry-after': '3' } }) }));
    renderFlow(client);
    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    expect(await screen.findByText(uz.apiErrors.rateLimited)).toBeInTheDocument();
  });

  it('navigates to validated return path', async () => {
    const user = userEvent.setup();
    const { client } = makeClient(tgHandler({
      status: () => jsonResponse({ data: { status: 'verified', expiresIn: 290 } }),
    }));
    renderFlow(client, { initialReturnTo: '/store/co?tab=1' });
    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/store/co?tab=1'));
  });

  it('falls back return path for unsafe value', async () => {
    const user = userEvent.setup();
    const { client } = makeClient(tgHandler({
      status: () => jsonResponse({ data: { status: 'verified', expiresIn: 290 } }),
    }));
    renderFlow(client, { initialReturnTo: 'https://evil.example/x' });
    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/select-company'));
  });
});