import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ApiClient } from './client';
import {
  DEFAULT_API_BASE_URL,
  buildApiUrl,
  createApiClient,
  resolveApiBaseUrl,
  type FetchLike,
} from './client';
import { ApiError, isApiError, parseRetryAfter } from './errors';
import {
  SessionSupersededError,
  createMemorySessionStore,
  type MemorySessionStore,
  type SessionTokens,
} from './session';

interface RecordedCall {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body: unknown;
  readonly init: RequestInit;
}

type MockHandler = (call: RecordedCall, index: number) => Response | Promise<Response>;

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function mockFetch(handler: MockHandler): {
  readonly fetchImpl: FetchLike;
  readonly calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const fetchImpl: FetchLike = async (input, init = {}) => {
    const headers = new Headers(init.headers);
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    const call: RecordedCall = {
      url: urlOf(input),
      method: init.method ?? 'GET',
      headers,
      body,
      init,
    };
    calls.push(call);
    return handler(call, calls.length - 1);
  };
  return { fetchImpl, calls };
}

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function errorResponse(
  status: number,
  code: string,
  headers: Record<string, string> = {},
): Response {
  return jsonResponse(
    {
      error: {
        code,
        message: 'Server diagnostic message',
        details: [{ field: 'price', issue: 'must be a decimal string' }],
        requestId: 'req-1',
        timestamp: '2026-01-01T00:00:00.000Z',
      },
    },
    status,
    headers,
  );
}

function deferred<T>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const TOKENS_1: SessionTokens = {
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  expiresIn: 900,
};

const TOKENS_2: SessionTokens = {
  accessToken: 'access-2',
  refreshToken: 'refresh-2',
  expiresIn: 900,
};

const TOKENS_3: SessionTokens = {
  accessToken: 'access-3',
  refreshToken: 'refresh-3',
  expiresIn: 900,
};

function clientWith(
  handler: MockHandler,
  existingSession?: ReturnType<typeof createMemorySessionStore>,
): { client: ApiClient; session: MemorySessionStore; calls: RecordedCall[] } {
  const session = existingSession ?? createMemorySessionStore();
  const mock = mockFetch(handler);
  const client = createApiClient({
    baseUrl: '/api/v1',
    session,
    fetchImpl: mock.fetchImpl,
  });
  return { client, session, calls: mock.calls };
}

afterEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('API base URL and serialization', () => {
  it('uses the same-origin /api/v1 default when public configuration is absent', () => {
    expect(resolveApiBaseUrl(undefined)).toBe(DEFAULT_API_BASE_URL);
    expect(resolveApiBaseUrl('')).toBe(DEFAULT_API_BASE_URL);
    expect(resolveApiBaseUrl('   ')).toBe(DEFAULT_API_BASE_URL);
  });

  it('normalizes trailing slashes and accepts public http(s) or same-origin paths', () => {
    expect(resolveApiBaseUrl('https://api.example.test/api/v1/')).toBe(
      'https://api.example.test/api/v1',
    );
    expect(resolveApiBaseUrl('http://localhost:4000/api/v1')).toBe(
      'http://localhost:4000/api/v1',
    );
    expect(resolveApiBaseUrl('/api/v1/')).toBe('/api/v1');
  });

  it('rejects non-http protocols and protocol-relative URLs', () => {
    expect(() => resolveApiBaseUrl('ftp://api.example.test')).toThrow(
      /NEXT_PUBLIC_API_BASE_URL/,
    );
    expect(() => resolveApiBaseUrl('//evil.example.test')).toThrow(
      /NEXT_PUBLIC_API_BASE_URL/,
    );
    expect(() => resolveApiBaseUrl('https://api.example.test/?token=secret')).toThrow(
      /NEXT_PUBLIC_API_BASE_URL/,
    );
  });

  it('builds query strings and skips nullish values', () => {
    expect(
      buildApiUrl('/api/v1/', '/products', {
        q: 'non dairy',
        page: 2,
        brand: undefined,
        category: null,
      }),
    ).toBe('/api/v1/products?page=2&q=non+dairy');
    expect(buildApiUrl('https://api.example.test/api/v1', 'products')).toBe(
      'https://api.example.test/api/v1/products',
    );
  });
});

describe('API transport', () => {
  it('serializes JSON bodies, query values, and a Bearer token with no-store behavior', async () => {
    const { client, session, calls } = clientWith(() =>
      jsonResponse({ data: { id: 'offer-1' } }),
    );
    session.establish(TOKENS_1);

    await client.request('/companies/company-1/offers/offer-1', {
      method: 'PATCH',
      query: { page: 2, status: undefined, sort: 'name' },
      body: { price: '12500.00', packQuantity: null, minOrderQty: 3 },
    });

    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.url).toBe(
      '/api/v1/companies/company-1/offers/offer-1?page=2&sort=name',
    );
    expect(call.method).toBe('PATCH');
    expect(call.headers.get('authorization')).toBe('Bearer access-1');
    expect(call.headers.get('content-type')).toBe('application/json');
    expect(call.headers.get('accept')).toBe('application/json');
    expect(call.headers.get('x-company-id')).toBeNull();
    expect(call.init.cache).toBe('no-store');
    expect(call.init.credentials).toBe('omit');
    expect(call.body).toEqual({ price: '12500.00', packQuantity: null, minOrderQty: 3 });
  });

  it('omits Authorization for public requests and never sends X-Company-Id', async () => {
    const { client, session, calls } = clientWith(() =>
      jsonResponse({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }),
    );
    session.establish(TOKENS_1);

    await client.request('/products', { auth: false, retryOnAuth: false });

    const call = calls[0]!;
    expect(call.headers.get('authorization')).toBeNull();
    expect(call.headers.get('x-company-id')).toBeNull();
    expect(call.init.credentials).toBe('omit');
  });

  it('parses the backend error envelope, status, details, and Retry-After', async () => {
    const { client, session } = clientWith(() =>
      errorResponse(429, 'CONTACT_RATE_LIMITED', { 'retry-after': '7' }),
    );
    session.establish(TOKENS_1);

    const error: unknown = await client
      .request('/companies/c/offers/o/contact', { method: 'POST', body: { channel: 'phone' } })
      .catch((caught: unknown) => caught);

    expect(isApiError(error)).toBe(true);
    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.status).toBe(429);
    expect(apiError.code).toBe('CONTACT_RATE_LIMITED');
    expect(apiError.serverMessage).toBe('Server diagnostic message');
    expect(apiError.details).toEqual([
      { field: 'price', issue: 'must be a decimal string' },
    ]);
    expect(apiError.requestId).toBe('req-1');
    expect(apiError.timestamp).toBe('2026-01-01T00:00:00.000Z');
    expect(apiError.retryAfterSeconds).toBe(7);
  });

  it('parses Retry-After delay-seconds and HTTP-date values', () => {
    expect(parseRetryAfter('12')).toBe(12);
    expect(parseRetryAfter('0')).toBe(0);
    expect(parseRetryAfter('-1')).toBeNull();
    expect(parseRetryAfter('not a date')).toBeNull();
    expect(parseRetryAfter(null)).toBeNull();
    expect(
      parseRetryAfter('Wed, 21 Oct 2026 07:28:00 GMT', Date.parse('2026-10-21T07:27:55Z')),
    ).toBe(5);
    expect(
      parseRetryAfter('Wed, 21 Oct 2026 07:28:00 GMT', Date.parse('2026-10-21T07:29:00Z')),
    ).toBe(0);
  });

  it('handles 204 No Content without parsing JSON', async () => {
    const { client, session, calls } = clientWith(() => new Response(null, { status: 204 }));
    session.establish(TOKENS_1);

    const result = await client.request<void>('/auth/logout', { method: 'POST' });
    expect(result).toBeUndefined();
    expect(calls[0]!.headers.get('authorization')).toBe('Bearer access-1');
  });

  it('throws a typed error when a successful response is not valid JSON', async () => {
    const { client, session } = clientWith(
      () => new Response('<html>proxy</html>', { status: 200 }),
    );
    session.establish(TOKENS_1);

    const error: unknown = await client.request('/products').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('INVALID_RESPONSE');
    expect((error as ApiError).status).toBe(200);
  });
});

describe('refresh coordination', () => {
  it('shares one refresh request across simultaneous 401s and retries each request once', async () => {
    const refreshGate = deferred<Response>();
    const { client, session, calls } = clientWith((call) => {
      if (call.url === '/api/v1/auth/refresh') {
        return refreshGate.promise;
      }
      if (call.headers.get('authorization') === 'Bearer access-1') {
        return errorResponse(401, 'AUTH_INVALID_TOKEN');
      }
      if (call.url.endsWith('/first')) return jsonResponse({ data: 'first' });
      if (call.url.endsWith('/second')) return jsonResponse({ data: 'second' });
      return jsonResponse({ error: { code: 'UNEXPECTED', message: 'unexpected', requestId: 'r', timestamp: 't' } }, 500);
    });
    session.establish(TOKENS_1);

    const first = client.request<{ data: string }>('/first');
    const second = client.request<{ data: string }>('/second');

    await vi.waitFor(() => {
      expect(calls.filter((call) => call.url === '/api/v1/auth/refresh')).toHaveLength(1);
    });
    const refreshCalls = calls.filter((call) => call.url === '/api/v1/auth/refresh');
    expect(refreshCalls[0]!.method).toBe('POST');
    expect(refreshCalls[0]!.body).toEqual({ refreshToken: 'refresh-1' });
    expect(refreshCalls[0]!.headers.get('authorization')).toBeNull();

    refreshGate.resolve(
      jsonResponse({
        data: { accessToken: 'access-2', refreshToken: 'refresh-2', tokenType: 'Bearer', expiresIn: 900 },
      }),
    );

    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult).toEqual({ data: 'first' });
    expect(secondResult).toEqual({ data: 'second' });

    expect(calls.filter((call) => call.url === '/api/v1/auth/refresh')).toHaveLength(1);
    expect(calls.filter((call) => call.url.endsWith('/first'))).toHaveLength(2);
    expect(calls.filter((call) => call.url.endsWith('/second'))).toHaveLength(2);
    expect(
      calls
        .filter((call) => !call.url.endsWith('/auth/refresh'))
        .map((call) => call.headers.get('authorization')),
    ).toEqual([
      'Bearer access-1',
      'Bearer access-1',
      'Bearer access-2',
      'Bearer access-2',
    ]);
    expect(session.getSnapshot()).toEqual({
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
      expiresIn: 900,
      generation: 1,
    });
  });

  it('rotates both tokens atomically and never reuses an old refresh token', async () => {
    const { client, session, calls } = clientWith((call) => {
      if (call.url === '/api/v1/auth/refresh') {
        const body = call.body as { refreshToken: string };
        if (body.refreshToken === 'refresh-1') {
          return jsonResponse({
            data: { accessToken: 'access-2', refreshToken: 'refresh-2', tokenType: 'Bearer', expiresIn: 900 },
          });
        }
        if (body.refreshToken === 'refresh-2') {
          return jsonResponse({
            data: { accessToken: 'access-3', refreshToken: 'refresh-3', tokenType: 'Bearer', expiresIn: 900 },
          });
        }
        return errorResponse(401, 'AUTH_REFRESH_REUSE');
      }
      if (call.headers.get('authorization') === 'Bearer access-1') {
        return errorResponse(401, 'AUTH_INVALID_TOKEN');
      }
      if (call.headers.get('authorization') === 'Bearer access-2') {
        if (calls.filter((item) => item.url.endsWith('/resource')).length === 2) {
          return jsonResponse({ data: 'first' });
        }
        return errorResponse(401, 'AUTH_INVALID_TOKEN');
      }
      if (call.headers.get('authorization') === 'Bearer access-3') {
        return jsonResponse({ data: 'second' });
      }
      return errorResponse(500, 'UNEXPECTED');
    });
    session.establish(TOKENS_1);

    await expect(client.request('/resource')).resolves.toEqual({ data: 'first' });
    expect(session.getSnapshot()).toMatchObject({
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
    });

    await expect(client.request('/resource')).resolves.toEqual({ data: 'second' });
    expect(session.getSnapshot()).toEqual({
      accessToken: 'access-3',
      refreshToken: 'refresh-3',
      expiresIn: 900,
      generation: 1,
    });
    expect(
      calls
        .filter((call) => call.url === '/api/v1/auth/refresh')
        .map((call) => call.body),
    ).toEqual([{ refreshToken: 'refresh-1' }, { refreshToken: 'refresh-2' }]);
  });

  it('clears the session and propagates the error when refresh fails', async () => {
    const { client, session } = clientWith((call) => {
      if (call.url === '/api/v1/auth/refresh') {
        return errorResponse(503, 'AUTH_REFRESH_UNAVAILABLE');
      }
      return errorResponse(401, 'AUTH_INVALID_TOKEN');
    });
    session.establish(TOKENS_1);
    const initialGeneration = session.getGeneration();

    const error: unknown = await client.request('/resource').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('AUTH_REFRESH_UNAVAILABLE');
    expect(session.getSnapshot()).toEqual({
      accessToken: null,
      refreshToken: null,
      expiresIn: null,
      generation: initialGeneration + 1,
    });
  });

  it('clears the session when refresh reports AUTH_REFRESH_REUSE', async () => {
    const { client, session } = clientWith((call) => {
      if (call.url === '/api/v1/auth/refresh') {
        return errorResponse(401, 'AUTH_REFRESH_REUSE');
      }
      return errorResponse(401, 'AUTH_INVALID_TOKEN');
    });
    session.establish(TOKENS_1);

    const error: unknown = await client.request('/resource').catch((caught: unknown) => caught);

    expect((error as ApiError).code).toBe('AUTH_REFRESH_REUSE');
    expect(session.getSnapshot().accessToken).toBeNull();
    expect(session.getSnapshot().refreshToken).toBeNull();
  });

  it('does not resurrect a logged-out session when refresh finishes later', async () => {
    const refreshGate = deferred<Response>();
    let refreshStarted = false;
    const { client, session, calls } = clientWith((call) => {
      if (call.url === '/api/v1/auth/refresh') {
        refreshStarted = true;
        return refreshGate.promise;
      }
      return errorResponse(401, 'AUTH_INVALID_TOKEN');
    });
    session.establish(TOKENS_1);

    const pending = client.request('/resource');
    const pendingOutcome = pending.catch((caught: unknown) => caught);
    await vi.waitFor(() => expect(refreshStarted).toBe(true));

    session.clear();
    const loggedOutGeneration = session.getGeneration();

    refreshGate.resolve(
      jsonResponse({
        data: { accessToken: 'access-2', refreshToken: 'refresh-2', tokenType: 'Bearer', expiresIn: 900 },
      }),
    );

    const outcome = await pendingOutcome;
    expect(outcome).toBeInstanceOf(SessionSupersededError);
    expect(session.getSnapshot()).toEqual({
      accessToken: null,
      refreshToken: null,
      expiresIn: null,
      generation: loggedOutGeneration,
    });
    expect(calls.filter((call) => call.url.endsWith('/resource'))).toHaveLength(1);
  });

  it('does not let a stale refresh overwrite a newer login', async () => {
    const refreshGate = deferred<Response>();
    let refreshStarted = false;
    const { client, session, calls } = clientWith((call) => {
      if (call.url === '/api/v1/auth/refresh') {
        refreshStarted = true;
        return refreshGate.promise;
      }
      return errorResponse(401, 'AUTH_INVALID_TOKEN');
    });
    session.establish(TOKENS_1);

    const pending = client.request('/resource');
    const pendingOutcome = pending.catch((caught: unknown) => caught);
    await vi.waitFor(() => expect(refreshStarted).toBe(true));

    session.clear();
    session.establish({ accessToken: 'new-access', refreshToken: 'new-refresh', expiresIn: 900 });
    const newerGeneration = session.getGeneration();

    refreshGate.resolve(
      jsonResponse({
        data: { accessToken: 'access-2', refreshToken: 'refresh-2', tokenType: 'Bearer', expiresIn: 900 },
      }),
    );

    const outcome = await pendingOutcome;
    expect(outcome).toBeInstanceOf(SessionSupersededError);
    expect(session.getSnapshot()).toEqual({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
      expiresIn: 900,
      generation: newerGeneration,
    });
    expect(calls.filter((call) => call.url.endsWith('/resource'))).toHaveLength(1);
  });

  it('never allows more than one retry after a 401', async () => {
    const { client, session, calls } = clientWith((call) => {
      if (call.url === '/api/v1/auth/refresh') {
        return jsonResponse({
          data: { accessToken: 'access-2', refreshToken: 'refresh-2', tokenType: 'Bearer', expiresIn: 900 },
        });
      }
      return errorResponse(401, 'AUTH_INVALID_TOKEN');
    });
    session.establish(TOKENS_1);

    const error: unknown = await client.request('/resource').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('AUTH_INVALID_TOKEN');
    expect(calls.filter((call) => call.url.endsWith('/resource'))).toHaveLength(2);
    expect(calls.filter((call) => call.url === '/api/v1/auth/refresh')).toHaveLength(1);
    expect(session.getSnapshot().accessToken).toBeNull();
  });

  it('does not replay a non-idempotent mutation after an ordinary server error', async () => {
    const { client, session, calls } = clientWith(() =>
      errorResponse(500, 'INTERNAL_SERVER_ERROR'),
    );
    session.establish(TOKENS_1);

    const error: unknown = await client
      .request('/companies/c/offers/o', { method: 'PATCH', body: { price: '99.00' } })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('PATCH');
    expect(session.getSnapshot().accessToken).toBe('access-1');
  });

  it('retries a mutation once only after the known pre-execution 401 rejection', async () => {
    const { client, session, calls } = clientWith((call) => {
      if (call.url === '/api/v1/auth/refresh') {
        return jsonResponse({
          data: { accessToken: 'access-2', refreshToken: 'refresh-2', tokenType: 'Bearer', expiresIn: 900 },
        });
      }
      if (call.headers.get('authorization') === 'Bearer access-1') {
        return errorResponse(401, 'AUTH_INVALID_TOKEN');
      }
      return jsonResponse({ data: { id: 'offer-1' } });
    });
    session.establish(TOKENS_1);

    await expect(
      client.request('/companies/c/offers/o', {
        method: 'PATCH',
        body: { price: '99.00' },
      }),
    ).resolves.toEqual({ data: { id: 'offer-1' } });

    const patches = calls.filter((call) => call.method === 'PATCH');
    expect(patches).toHaveLength(2);
    expect(patches.map((call) => call.body)).toEqual([
      { price: '99.00' },
      { price: '99.00' },
    ]);
    expect(patches.map((call) => call.headers.get('authorization'))).toEqual([
      'Bearer access-1',
      'Bearer access-2',
    ]);
  });

  it('retries once when tokens were already rotated by another request', async () => {
    const { client, session, calls } = clientWith((call) => {
      if (call.headers.get('authorization') === 'Bearer access-1') {
        return errorResponse(401, 'AUTH_INVALID_TOKEN');
      }
      return jsonResponse({ data: 'ok' });
    });
    session.establish(TOKENS_1);

    const firstCall = client.request('/resource');
    // Simulate another request completing a refresh before this 401 arrives.
    session.rotate(session.getGeneration(), TOKENS_2);
    await expect(firstCall).resolves.toEqual({ data: 'ok' });

    expect(calls).toHaveLength(2);
    expect(calls.filter((call) => call.url.endsWith('/auth/refresh'))).toHaveLength(0);
  });

  it('does not refresh after logout invalidated the request generation', async () => {
    let releaseFirst: (() => void) | undefined;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const { client, session, calls } = clientWith(async (call) => {
      if (call.url.endsWith('/resource')) {
        await firstGate;
      }
      return errorResponse(401, 'AUTH_INVALID_TOKEN');
    });
    session.establish(TOKENS_1);

    const pending = client.request('/resource');
    session.clear();
    releaseFirst?.();

    const error: unknown = await pending.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('AUTH_INVALID_TOKEN');
    expect(calls.filter((call) => call.url.endsWith('/auth/refresh'))).toHaveLength(0);
    expect(session.getSnapshot().accessToken).toBeNull();
  });

  it('respects an already-aborted AbortSignal without calling fetch', async () => {
    const { client, session, calls } = clientWith(() => jsonResponse({ data: null }));
    session.establish(TOKENS_1);
    const controller = new AbortController();
    controller.abort();

    await expect(
      client.request('/resource', { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toHaveLength(0);
  });
});

describe('session storage and logging security', () => {
  it('does not persist tokens to localStorage, sessionStorage, or cookies', async () => {
    const localSet = vi.spyOn(Storage.prototype, 'setItem');
    const cookieSet = vi.spyOn(document, 'cookie', 'set');
    const logSpy = vi.spyOn(console, 'log');
    const infoSpy = vi.spyOn(console, 'info');
    const warnSpy = vi.spyOn(console, 'warn');
    const errorSpy = vi.spyOn(console, 'error');

    const { client, session } = clientWith((call) => {
      if (call.url === '/api/v1/auth/refresh') {
        return jsonResponse({
          data: { accessToken: 'access-2', refreshToken: 'refresh-2', tokenType: 'Bearer', expiresIn: 900 },
        });
      }
      if (call.headers.get('authorization') === 'Bearer access-1') {
        return errorResponse(401, 'AUTH_INVALID_TOKEN');
      }
      return jsonResponse({ data: 'ok' });
    });

    session.establish(TOKENS_1);
    await client.request('/resource');

    expect(localSet).not.toHaveBeenCalled();
    expect(cookieSet).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(document.cookie).toBe('');
    expect(logSpy).not.toHaveBeenCalled();
    expect(infoSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('keeps snapshots immutable and stable for useSyncExternalStore', () => {
    const session = createMemorySessionStore();
    const listener = vi.fn();
    const unsubscribe = session.subscribe(listener);
    const before = session.getSnapshot();
    expect(session.getSnapshot()).toBe(before);

    const afterEstablish = session.establish(TOKENS_1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(before.accessToken).toBeNull();
    expect(afterEstablish).toMatchObject({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      expiresIn: 900,
      generation: 1,
    });

    expect(session.rotate(1, TOKENS_2)).toBe(true);
    expect(session.getSnapshot()).toMatchObject({
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
      generation: 1,
    });
    expect(session.rotate(999, TOKENS_3)).toBe(false);
    expect(session.getSnapshot().accessToken).toBe('access-2');

    unsubscribe();
    session.clear();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
