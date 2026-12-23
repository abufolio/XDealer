import { expect, type Page } from '@playwright/test';

export const API_BASE = process.env.E2E_API_BASE_URL ?? 'http://127.0.0.1:4001/api/v1';
export const TEST_TOKEN = process.env.E2E_TEST_TOKEN ?? 'e2e-local-token';

export interface IssuedSession {
  readonly accessToken: string;
  readonly refreshToken: string;
}

export async function retrieveOtp(phone: string): Promise<string> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const response = await fetch(
      `${API_BASE}/auth/test/otp/latest?phone=${encodeURIComponent(phone)}`,
      { headers: { 'X-E2E-Test-Token': TEST_TOKEN } },
    );
    if (response.ok) {
      const body = (await response.json()) as { data?: { code?: string } };
      if (typeof body.data?.code === 'string') {
        return body.data.code;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('OTP code was not available in time.');
}

export async function clearOtp(phone: string): Promise<void> {
  await fetch(`${API_BASE}/auth/test/otp?phone=${encodeURIComponent(phone)}`, {
    method: 'DELETE',
    headers: { 'X-E2E-Test-Token': TEST_TOKEN },
  });
}

export interface LoginOptions {
  readonly returnTo?: string | undefined;
}

/**
 * Log in through the real browser UI and real API. Returns the issued tokens
 * captured from the real `/auth/complete` response for direct API assertions.
 */
export async function login(
  page: Page,
  phone: string,
  options: LoginOptions = {},
): Promise<IssuedSession> {
  await clearOtp(phone);
  const loginPath =
    options.returnTo === undefined
      ? '/login'
      : `/login?returnTo=${encodeURIComponent(options.returnTo)}`;
  await page.goto(loginPath);
  await page.getByLabel('Telefon raqami').fill(phone);
  await page.getByRole('button', { name: 'Kod olish' }).click();
  await expect(page.locator('input[aria-label*="raqam"]').first()).toBeVisible();
  const code = await retrieveOtp(phone);
  await page.locator('input[aria-label*="raqam"]').first().pressSequentially(code, { delay: 30 });

  const completeResponsePromise = page.waitForResponse(
    (response) =>
      response.url().includes('/auth/complete') &&
      response.request().method() === 'POST' &&
      response.ok(),
    { timeout: 20_000 },
  );
  await page.getByRole('button', { name: 'Kodni tasdiqlash' }).click();
  const completeResponse = await completeResponsePromise;
  const body = (await completeResponse.json()) as {
    data: IssuedSession & { tokenType: string; expiresIn: number };
  };
  await page.waitForURL((url) => url.pathname !== '/login');
  return { accessToken: body.data.accessToken, refreshToken: body.data.refreshToken };
}

export interface ApiResult {
  readonly status: number;
  readonly body: unknown;
}

export async function apiRequest(
  path: string,
  options: {
    readonly method?: string;
    readonly accessToken?: string | undefined;
    readonly body?: unknown;
  } = {},
): Promise<ApiResult> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.accessToken !== undefined) {
    headers['Authorization'] = `Bearer ${options.accessToken}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const text = await response.text();
  let body: unknown = null;
  if (text !== '') {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: response.status, body };
}

export function errorCode(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) {
    return undefined;
  }
  const error = (body as Record<string, unknown>)['error'];
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const code = (error as Record<string, unknown>)['code'];
  return typeof code === 'string' ? code : undefined;
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
