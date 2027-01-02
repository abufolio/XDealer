import { afterEach, describe, expect, it } from 'vitest';

import { createApiClient } from './client';
import type { ApiClient } from './client';
import { createMemorySessionStore } from './session';
import {
  completeTelegramChallenge,
  createTelegramChallenge,
  getTelegramChallengeStatus,
} from './auth';
import { isApiError } from './errors';

interface RecordedCall {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body: unknown;
  readonly signal: AbortSignal | null;
  readonly credentials: RequestCredentials | undefined;
}

function mockFetch(handler: (call: RecordedCall, index: number) => Response | Promise<Response>) {
  const calls: RecordedCall[] = [];
  const fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> = async (
    input,
    init = {},
  ) => {
    const call: RecordedCall = {
      url: typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url,
      method: init.method ?? 'GET',
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
      signal: init.signal ?? null,
      credentials: init.credentials,
    };
    calls.push(call);
    return handler(call, calls.length - 1);
  };
  return { fetchImpl, calls };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function errorResponse(status: number, code: string, headers: Record<string, string> = {}): Response {
  return jsonResponse(
    { error: { code, message: `SERVER_${code}`, requestId: 'r', timestamp: 't' } },
    status,
    headers,
  );
}

function makeClient(handler: (call: RecordedCall, index: number) => Response | Promise<Response>) {
  const mock = mockFetch(handler);
  const session = createMemorySessionStore();
  const client: ApiClient = createApiClient({ baseUrl: '/api/v1', session, fetchImpl: mock.fetchImpl });
  return { client, calls: mock.calls };
}

afterEach(() => {
  // no-op
});

describe('Telegram challenge API client', () => {
  it('creates a challenge with POST, body, credentials include, and parses response', async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse({ data: { challengeId: 'ch-1', expiresIn: 300, botDeepLink: 'https://t.me/bot?start=auth_ch-1' } }),
    );
    const result = await createTelegramChallenge({ phone: '+998901234567' }, { client });
    expect(result).toEqual({ challengeId: 'ch-1', expiresIn: 300, botDeepLink: 'https://t.me/bot?start=auth_ch-1' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url).toBe('/api/v1/auth/telegram/challenges');
    expect(calls[0]!.body).toEqual({ phone: '+998901234567' });
    expect(calls[0]!.credentials).toBe('include');
  });

  it('does not send Authorization for challenge creation', async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse({ data: { challengeId: 'ch-1', expiresIn: 300, botDeepLink: 'https://t.me/bot?start=auth_ch-1' } }),
    );
    await createTelegramChallenge({ phone: '+998901234567' }, { client });
    expect(calls[0]!.headers.get('authorization')).toBeNull();
  });

  it('propagates AbortSignal on create', async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse({ data: { challengeId: 'ch-1', expiresIn: 300, botDeepLink: 'https://t.me/bot?start=auth_ch-1' } }),
    );
    const controller = new AbortController();
    await createTelegramChallenge({ phone: '+998901234567' }, { client, signal: controller.signal });
    expect(calls[0]!.signal).toBe(controller.signal);
  });

  it('fetches status with GET, credentials include, and parses response', async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse({ data: { status: 'pending', expiresIn: 120 } }),
    );
    const result = await getTelegramChallengeStatus('ch-1', { client });
    expect(result).toEqual({ status: 'pending', expiresIn: 120 });
    expect(calls[0]!.method).toBe('GET');
    expect(calls[0]!.url).toBe('/api/v1/auth/telegram/challenges/ch-1/status');
    expect(calls[0]!.credentials).toBe('include');
  });

  it('encodes challenge id in status path', async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse({ data: { status: 'pending', expiresIn: 120 } }),
    );
    await getTelegramChallengeStatus('a b', { client });
    expect(calls[0]!.url).toBe('/api/v1/auth/telegram/challenges/a%20b/status');
  });

  it('completes with POST, body, credentials include, and returns tokens', async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse({ data: { accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresIn: 900 } }),
    );
    const result = await completeTelegramChallenge({ challengeId: 'ch-1' }, { client });
    expect(result).toEqual({ accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresIn: 900 });
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url).toBe('/api/v1/auth/telegram/complete');
    expect(calls[0]!.body).toEqual({ challengeId: 'ch-1' });
    expect(calls[0]!.credentials).toBe('include');
  });

  it('includes fullName in complete body when provided', async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse({ data: { accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresIn: 900 } }),
    );
    await completeTelegramChallenge({ challengeId: 'ch-1', fullName: 'Ali Valiyev' }, { client });
    expect(calls[0]!.body).toEqual({ challengeId: 'ch-1', fullName: 'Ali Valiyev' });
  });

  it('omits fullName from complete body when not provided', async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse({ data: { accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresIn: 900 } }),
    );
    await completeTelegramChallenge({ challengeId: 'ch-1' }, { client });
    expect(calls[0]!.body).not.toHaveProperty('fullName');
  });

  it('maps 429 Retry-After on create', async () => {
    const { client } = makeClient(() =>
      errorResponse(429, 'RATE_LIMITED', { 'retry-after': '5' }),
    );
    try {
      await createTelegramChallenge({ phone: '+998901234567' }, { client });
      throw new Error('expected throw');
    } catch (e) {
      expect(isApiError(e)).toBe(true);
      expect((e as { status: number }).status).toBe(429);
      expect((e as { retryAfterSeconds: number | null }).retryAfterSeconds).toBe(5);
    }
  });

  it('propagates AbortSignal on status', async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse({ data: { status: 'pending', expiresIn: 120 } }),
    );
    const controller = new AbortController();
    await getTelegramChallengeStatus('ch-1', { client, signal: controller.signal });
    expect(calls[0]!.signal).toBe(controller.signal);
  });

  it('propagates network error as status 0', async () => {
    const fetchImpl = async () => {
      throw new TypeError('network');
    };
    const session = createMemorySessionStore();
    const client = createApiClient({ baseUrl: '/api/v1', session, fetchImpl });
    try {
      await getTelegramChallengeStatus('ch-1', { client });
      throw new Error('expected throw');
    } catch (e) {
      expect(isApiError(e)).toBe(true);
      expect((e as { status: number }).status).toBe(0);
      expect((e as { code: string }).code).toBe('NETWORK_ERROR');
    }
  });
});