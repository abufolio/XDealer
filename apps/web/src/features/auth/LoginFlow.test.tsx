import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApiClient } from '../../lib/api/client';
import { sessionStore } from '../../lib/api/session';
import { clearLogoutFailure, clearLogoutIntent, notifyLogoutFailure } from '../../lib/auth/session-intent';
import { fillTemplate, getDictionary } from '../../messages';
import { LocaleProvider } from '../../providers/LocaleProvider';
import { SessionProvider } from '../../providers/SessionProvider';
import { createMockFetch, deferred, errorResponse, jsonResponse, type RecordedCall } from '../../test/http';
import { LoginFlow } from './LoginFlow';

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

function renderLogin(
  client: ReturnType<typeof makeClient>['client'],
  props: { initialReturnTo?: string | null; initialReason?: string | null } = {},
) {
  return render(
    <LocaleProvider>
      <SessionProvider>
        <LoginFlow client={client} {...props} />
      </SessionProvider>
    </LocaleProvider>,
  );
}

async function enterPhone(user: ReturnType<typeof userEvent.setup>, value = '901234567') {
  const input = screen.getByLabelText(/Telefon raqami/);
  await user.type(input, value);
}

async function enterOtp(user: ReturnType<typeof userEvent.setup>, code: string) {
  for (let index = 0; index < code.length; index += 1) {
    const input = screen.getByLabelText(
      fillTemplate(uz.auth.otpDigitLabel, { index: index + 1 }),
    );
    await user.type(input, code[index]!);
  }
}

function authSuccessHandler(options: {
  readonly request?: () => Response;
  readonly verify?: () => Response;
  readonly complete?: (call: RecordedCall, index: number) => Response;
}): (call: RecordedCall, index: number) => Response {
  return (call, index) => {
    const path = call.url.split('?')[0] ?? call.url;
    if (path === '/api/v1/auth/otp/request') {
      return options.request?.() ?? jsonResponse({ data: { expiresIn: 300 } });
    }
    if (path === '/api/v1/auth/otp/verify') {
      return options.verify?.() ?? jsonResponse({ data: { grant: 'grant-secret-1', expiresIn: 300 } });
    }
    if (path === '/api/v1/auth/complete') {
      if (options.complete !== undefined) {
        return options.complete(call, index);
      }
      return jsonResponse({
        data: {
          accessToken: 'access-secret-1',
          refreshToken: 'refresh-secret-1',
          tokenType: 'Bearer',
          expiresIn: 900,
        },
      });
    }
    return errorResponse(500, 'UNEXPECTED');
  };
}

function tokensResponse() {
  return jsonResponse({
    data: {
      accessToken: 'access-secret-1',
      refreshToken: 'refresh-secret-1',
      tokenType: 'Bearer',
      expiresIn: 900,
    },
  });
}

afterEach(() => {
  sessionStore.clear();
  window.localStorage.clear();
  window.sessionStorage.clear();
  document.documentElement.lang = 'uz-Latn';
  clearLogoutIntent();
  clearLogoutFailure();
});

describe('login: phone and OTP request', () => {
  it('validates an incomplete phone number and formats Uzbek input', async () => {
    const user = userEvent.setup();
    const { client, calls } = makeClient(authSuccessHandler({}));
    renderLogin(client);

    const input = screen.getByLabelText(/Telefon raqami/);
    await user.type(input, '123');
    expect(input).toHaveValue('+998 12 3');

    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));

    expect(await screen.findByText(uz.validation.invalidPhone)).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('requests an OTP with the normalized phone and shows server expiry', async () => {
    const user = userEvent.setup();
    const { client, calls } = makeClient(
      authSuccessHandler({ request: () => jsonResponse({ data: { expiresIn: 240 } }) }),
    );
    renderLogin(client);

    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));

    expect(await screen.findByText(uz.auth.codeSent)).toBeInTheDocument();
    expect(
      screen.getByText(fillTemplate(uz.auth.codeExpiresIn, { seconds: 240 })),
    ).toBeInTheDocument();
    expect(screen.getAllByLabelText(/-raqam$/)).toHaveLength(6);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('/api/v1/auth/otp/request');
    expect(calls[0]!.body).toEqual({ phone: '+998901234567' });
    expect(calls[0]!.url).not.toContain('998901234567');
  });

  it('shows a localized 429 message and respects Retry-After', async () => {
    const user = userEvent.setup();
    const { client, calls } = makeClient(
      authSuccessHandler({
        request: () => errorResponse(429, 'RATE_LIMITED', { headers: { 'retry-after': '7' } }),
      }),
    );
    renderLogin(client);

    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));

    expect(await screen.findByText(uz.apiErrors.rateLimited)).toBeInTheDocument();
    expect(
      screen.getByText(/Qayta yuborish \d+ soniyadan keyin mumkin/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: uz.auth.requestCode })).toBeDisabled();
    expect(calls).toHaveLength(1);
    expect(screen.queryByText('SERVER_DIAGNOSTIC_RATE_LIMITED')).not.toBeInTheDocument();
  });

  it('shows an honest localized 503 message when the SMS backend is unavailable', async () => {
    const user = userEvent.setup();
    const { client, calls } = makeClient(
      authSuccessHandler({
        request: () => errorResponse(503, 'OTP_RATE_LIMIT_BACKEND_UNAVAILABLE'),
      }),
    );
    renderLogin(client);

    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));

    expect(await screen.findByText(uz.apiErrors.otpUnavailable)).toBeInTheDocument();
    expect(screen.queryByText(uz.auth.codeSent)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: uz.auth.requestCode })).toBeInTheDocument();
    expect(calls).toHaveLength(1);
  });

  it('blocks duplicate OTP requests while one is pending', async () => {
    const user = userEvent.setup();
    const gate = deferred<Response>();
    const { client, calls } = makeClient(
      authSuccessHandler({ request: () => gate.promise as unknown as Response }),
    );
    renderLogin(client);

    await enterPhone(user);
    const button = screen.getByRole('button', { name: uz.auth.requestCode });
    await user.click(button);
    expect(button).toBeDisabled();

    const form = button.closest('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);
    expect(calls.filter((call) => call.url.endsWith('/auth/otp/request'))).toHaveLength(1);

    gate.resolve(jsonResponse({ data: { expiresIn: 300 } }));
    expect(await screen.findByText(uz.auth.codeSent)).toBeInTheDocument();
  });
});

describe('login: OTP verification and registration completion', () => {
  it('verifies an existing user and establishes a memory-only session', async () => {
    const user = userEvent.setup();
    const consoleLog = vi.spyOn(console, 'log');
    const consoleInfo = vi.spyOn(console, 'info');
    const consoleWarn = vi.spyOn(console, 'warn');
    const consoleError = vi.spyOn(console, 'error');
    const localSet = vi.spyOn(Storage.prototype, 'setItem');
    const cookieSet = vi.spyOn(document, 'cookie', 'set');
    const { client, calls } = makeClient(authSuccessHandler({}));
    renderLogin(client);

    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    await screen.findByText(uz.auth.codeSent);
    await enterOtp(user, '123456');
    await user.click(screen.getByRole('button', { name: uz.auth.verifyCode }));

    await waitFor(() =>
      expect(sessionStore.getSnapshot()).toMatchObject({
        accessToken: 'access-secret-1',
        refreshToken: 'refresh-secret-1',
        expiresIn: 900,
      }),
    );
    expect(router.replace).toHaveBeenCalledWith('/select-company');

    const verifyCall = calls.find((call) => call.url.endsWith('/auth/otp/verify'));
    expect(verifyCall?.body).toEqual({ phone: '+998901234567', code: '123456' });
    const completeCalls = calls.filter((call) => call.url.endsWith('/auth/complete'));
    expect(completeCalls).toHaveLength(1);
    expect(completeCalls[0]!.body).toEqual({ grant: 'grant-secret-1' });
    expect(completeCalls[0]!.body).not.toHaveProperty('fullName');

    // Grant and tokens are not rendered, persisted, or logged.
    for (const secret of ['grant-secret-1', 'access-secret-1', 'refresh-secret-1', '123456']) {
      expect(document.body.innerHTML).not.toContain(secret);
    }
    for (const call of calls) {
      expect(call.url).not.toContain('123456');
      expect(call.url).not.toContain('grant-secret-1');
      expect(call.url).not.toContain('998901234567');
      expect(call.headers.get('x-company-id')).toBeNull();
    }
    expect(localSet).not.toHaveBeenCalled();
    expect(cookieSet).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(document.cookie).toBe('');
    for (const spy of [consoleLog, consoleInfo, consoleWarn, consoleError]) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('shows a localized failure for an invalid OTP and does not complete login', async () => {
    const user = userEvent.setup();
    const { client, calls } = makeClient(
      authSuccessHandler({
        verify: () => errorResponse(401, 'AUTH_INVALID_OTP'),
      }),
    );
    renderLogin(client);

    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    await screen.findByText(uz.auth.codeSent);
    await enterOtp(user, '111111');
    await user.click(screen.getByRole('button', { name: uz.auth.verifyCode }));

    expect((await screen.findAllByText(uz.apiErrors.invalidOtp)).length).toBeGreaterThan(0);
    expect(calls.filter((call) => call.url.endsWith('/auth/complete'))).toHaveLength(0);
    expect(sessionStore.getSnapshot().accessToken).toBeNull();
    expect(screen.getByRole('button', { name: uz.auth.verifyCode })).toBeInTheDocument();
  });

  it('requires exactly six numeric digits before calling verify', async () => {
    const user = userEvent.setup();
    const { client, calls } = makeClient(authSuccessHandler({}));
    renderLogin(client);

    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    await screen.findByText(uz.auth.codeSent);

    const first = screen.getByLabelText(
      fillTemplate(uz.auth.otpDigitLabel, { index: 1 }),
    );
    expect(first).toHaveAttribute('inputmode', 'numeric');
    expect(first).toHaveAttribute('maxlength', '1');

    await enterOtp(user, '12');
    await user.click(screen.getByRole('button', { name: uz.auth.verifyCode }));

    expect(await screen.findByText(uz.validation.invalidOtp)).toBeInTheDocument();
    expect(calls.filter((call) => call.url.endsWith('/auth/otp/verify'))).toHaveLength(0);
  });

  it('supports pasting a six-digit code and arrow/backspace navigation', async () => {
    const user = userEvent.setup();
    const { client } = makeClient(authSuccessHandler({}));
    renderLogin(client);

    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    await screen.findByText(uz.auth.codeSent);

    const inputs = screen.getAllByLabelText(/-raqam$/);
    fireEvent.paste(inputs[0]!, {
      clipboardData: { getData: () => '123456' },
    });

    await waitFor(() => {
      const values = screen
        .getAllByLabelText(/-raqam$/)
        .map((input) => (input as HTMLInputElement).value);
      expect(values).toEqual(['1', '2', '3', '4', '5', '6']);
    });

    const sixth = screen.getByLabelText(
      fillTemplate(uz.auth.otpDigitLabel, { index: 6 }),
    );
    await user.click(sixth);
    await user.keyboard('{ArrowLeft}');
    expect(
      screen.getByLabelText(fillTemplate(uz.auth.otpDigitLabel, { index: 5 })),
    ).toHaveFocus();
    await user.keyboard('{Backspace}');
    await waitFor(() => {
      expect(
        screen.getByLabelText(fillTemplate(uz.auth.otpDigitLabel, { index: 5 })),
      ).toHaveValue('');
    });
  });

  it('collects fullName for a new user and keeps the grant after validation failures', async () => {
    const user = userEvent.setup();
    let completeAttempt = 0;
    const { client, calls } = makeClient(
      authSuccessHandler({
        complete: (call) => {
          completeAttempt += 1;
          const body = call.body as { grant?: string; fullName?: string };
          if (completeAttempt === 1) {
            expect(body).toEqual({ grant: 'grant-secret-1' });
            // Actual backend response for a missing fullName on a new user.
            return errorResponse(400, 'VALIDATION_ERROR');
          }
          if (completeAttempt === 2) {
            expect(body).toEqual({ grant: 'grant-secret-1', fullName: 'Ali Valiyev' });
            // DTO validation response for a supplied fullName.
            return errorResponse(400, 'VALIDATION_FAILED', {
              details: [{ field: 'fullName', issue: 'maxLength' }],
            });
          }
          expect(body).toEqual({ grant: 'grant-secret-1', fullName: 'Ali Valiyev' });
          return tokensResponse();
        },
      }),
    );
    renderLogin(client);

    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    await screen.findByText(uz.auth.codeSent);
    await enterOtp(user, '123456');
    await user.click(screen.getByRole('button', { name: uz.auth.verifyCode }));

    expect(await screen.findByText(uz.auth.newAccountTitle)).toBeInTheDocument();

    // Client-side full-name validation does not call the API.
    await user.click(screen.getByRole('button', { name: uz.auth.completeRegistration }));
    expect(await screen.findByText(uz.auth.fullNameRequired)).toBeInTheDocument();
    expect(completeAttempt).toBe(1);

    const fullNameInput = screen.getByLabelText(/To‘liq ism/);
    await user.type(fullNameInput, '  Ali Valiyev  ');
    await user.click(screen.getByRole('button', { name: uz.auth.completeRegistration }));

    // Server validation failure keeps the grant and the full-name step.
    expect(await screen.findByText(uz.apiErrors.validation)).toBeInTheDocument();
    expect(screen.getByText(uz.auth.newAccountTitle)).toBeInTheDocument();
    expect(completeAttempt).toBe(2);

    await user.click(screen.getByRole('button', { name: uz.auth.completeRegistration }));

    await waitFor(() =>
      expect(sessionStore.getSnapshot()).toMatchObject({
        accessToken: 'access-secret-1',
        refreshToken: 'refresh-secret-1',
      }),
    );
    expect(completeAttempt).toBe(3);
    const completeCalls = calls.filter((call) => call.url.endsWith('/auth/complete'));
    expect(completeCalls.every((call) => (call.body as { grant: string }).grant === 'grant-secret-1')).toBe(true);
    expect(router.replace).toHaveBeenCalledWith('/select-company');
    expect(document.body.innerHTML).not.toContain('grant-secret-1');
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('does not enter the full-name step for a generic 400 or another validation field', async () => {
    const user = userEvent.setup();
    const { client } = makeClient(
      authSuccessHandler({
        complete: () =>
          errorResponse(400, 'VALIDATION_ERROR', {
            details: [{ field: 'grant', issue: 'isString' }],
          }),
      }),
    );
    renderLogin(client);

    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    await screen.findByText(uz.auth.codeSent);
    await enterOtp(user, '123456');
    await user.click(screen.getByRole('button', { name: uz.auth.verifyCode }));

    expect(await screen.findByText(uz.auth.completeFailed)).toBeInTheDocument();
    expect(screen.queryByText(uz.auth.newAccountTitle)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/To‘liq ism/)).not.toBeInTheDocument();
    expect(sessionStore.getSnapshot().accessToken).toBeNull();
  });

  it('does not treat a 422 completion response as a missing fullName', async () => {
    const user = userEvent.setup();
    const { client } = makeClient(
      authSuccessHandler({
        complete: () => errorResponse(422, 'UNPROCESSABLE_ENTITY'),
      }),
    );
    renderLogin(client);

    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    await screen.findByText(uz.auth.codeSent);
    await enterOtp(user, '123456');
    await user.click(screen.getByRole('button', { name: uz.auth.verifyCode }));

    expect(await screen.findByText(uz.auth.completeFailed)).toBeInTheDocument();
    expect(screen.queryByText(uz.auth.newAccountTitle)).not.toBeInTheDocument();
    expect(sessionStore.getSnapshot().accessToken).toBeNull();
  });

  it('prevents duplicate verify submissions while pending', async () => {
    const user = userEvent.setup();
    const verifyGate = deferred<Response>();
    const { client, calls } = makeClient(
      authSuccessHandler({
        verify: () => verifyGate.promise as unknown as Response,
      }),
    );
    renderLogin(client);

    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    await screen.findByText(uz.auth.codeSent);
    await enterOtp(user, '123456');
    const verifyButton = screen.getByRole('button', { name: uz.auth.verifyCode });
    await user.click(verifyButton);
    expect(verifyButton).toBeDisabled();

    const form = verifyButton.closest('form');
    fireEvent.submit(form as HTMLFormElement);
    expect(calls.filter((call) => call.url.endsWith('/auth/otp/verify'))).toHaveLength(1);

    verifyGate.resolve(errorResponse(401, 'AUTH_INVALID_OTP'));
    await screen.findAllByText(uz.apiErrors.invalidOtp);
  });

  it('navigates to a validated local return path after login', async () => {
    const user = userEvent.setup();
    const { client } = makeClient(authSuccessHandler({}));
    renderLogin(client, { initialReturnTo: '/store/company-1?tab=info' });

    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    await screen.findByText(uz.auth.codeSent);
    await enterOtp(user, '123456');
    await user.click(screen.getByRole('button', { name: uz.auth.verifyCode }));

    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith('/store/company-1?tab=info'),
    );
  });

  it('rejects an external return path and falls back to /select-company', async () => {
    const user = userEvent.setup();
    const { client } = makeClient(authSuccessHandler({}));
    renderLogin(client, { initialReturnTo: 'https://evil.example/steal' });

    await enterPhone(user);
    await user.click(screen.getByRole('button', { name: uz.auth.requestCode }));
    await screen.findByText(uz.auth.codeSent);
    await enterOtp(user, '123456');
    await user.click(screen.getByRole('button', { name: uz.auth.verifyCode }));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/select-company'));
    expect(router.replace).not.toHaveBeenCalledWith('https://evil.example/steal');
  });

  it('shows localized session-expired, logged-out, and logout-failure notices', async () => {
    const { client } = makeClient(authSuccessHandler({}));
    const view = renderLogin(client, { initialReason: 'session-expired' });
    expect(screen.getByText(uz.session.expiredTitle)).toBeInTheDocument();
    expect(screen.getByText(uz.session.expiredDescription)).toBeInTheDocument();
    view.unmount();

    const viewLoggedOut = renderLogin(client, { initialReason: 'logged-out' });
    expect(await screen.findByText(uz.auth.logoutSuccess)).toBeInTheDocument();
    act(() => {
      notifyLogoutFailure();
    });
    expect(await screen.findByText(uz.auth.logoutFailed)).toBeInTheDocument();
    viewLoggedOut.unmount();
  });
});
