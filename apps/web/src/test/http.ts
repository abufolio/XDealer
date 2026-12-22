import type { FetchLike } from '../lib/api/client';

export interface RecordedCall {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body: unknown;
  readonly signal: AbortSignal | null;
}

export function createMockFetch(
  handler: (call: RecordedCall, index: number) => Response | Promise<Response>,
): { readonly fetchImpl: FetchLike; readonly calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fetchImpl: FetchLike = async (input, init = {}) => {
    const call: RecordedCall = {
      url: typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url,
      method: init.method ?? 'GET',
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
      signal: init.signal ?? null,
    };
    calls.push(call);
    return handler(call, calls.length - 1);
  };
  return { fetchImpl, calls };
}

export function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

export function errorResponse(
  status: number,
  code: string,
  options: { readonly headers?: Record<string, string>; readonly details?: Array<{ field: string; issue: string }> } = {},
): Response {
  return jsonResponse(
    {
      error: {
        code,
        message: `SERVER_DIAGNOSTIC_${code}`,
        ...(options.details !== undefined ? { details: options.details } : {}),
        requestId: 'req-test',
        timestamp: '2026-01-01T00:00:00.000Z',
      },
    },
    status,
    options.headers ?? {},
  );
}

export function deferred<T>(): {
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
