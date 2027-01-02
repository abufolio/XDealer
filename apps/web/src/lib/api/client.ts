/**
 * Browser API transport for XDealer.
 *
 * - The base URL is public configuration only.
 * - Tokens are held in memory by MemorySessionStore and sent as Bearer tokens.
 * - Cookies and credentialed cross-origin requests are explicitly disabled.
 * - `X-Company-Id` is never sent; company scope comes from route parameters.
 * - Responses use `cache: "no-store"`.
 * - A protected request that receives a known pre-execution authentication
 *   rejection (`401 AUTH_INVALID_TOKEN`) gets one shared refresh attempt and at
 *   most one retry. Other failures are never replayed automatically.
 *
 * LIMITATION: the session survives only until page reload. Production browser
 * token transport is not decided in this milestone.
 */

import type { DataEnvelope } from './contracts';
import { ApiError, apiErrorFromResponse, isApiError } from './errors';
import {
  SessionSupersededError,
  sessionStore,
  type MemorySessionStore,
  type SessionTokens,
} from './session';

export const DEFAULT_API_BASE_URL = '/api/v1';
export const AUTH_REJECTION_CODE = 'AUTH_INVALID_TOKEN';

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
export type QueryValue = string | number | boolean | null | undefined;
export type QueryParams = Readonly<Record<string, QueryValue>>;
export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface ApiCallOptions {
  readonly signal?: AbortSignal | undefined;
  readonly credentials?: RequestCredentials | undefined;
}

export interface ApiRequestOptions extends ApiCallOptions {
  readonly method?: HttpMethod | undefined;
  readonly query?: QueryParams | undefined;
  readonly body?: unknown;
  readonly auth?: boolean | undefined;
  readonly retryOnAuth?: boolean | undefined;
  readonly credentials?: RequestCredentials | undefined;
}

export interface ApiClientOptions {
  readonly baseUrl?: string | undefined;
  readonly session?: MemorySessionStore | undefined;
  readonly fetchImpl?: FetchLike | undefined;
}

export interface ApiMethodOptions extends ApiCallOptions {
  /** Override the default client, mainly for isolated tests. */
  readonly client?: ApiClient | undefined;
}

interface InternalRequest {
  readonly path: string;
  readonly method: HttpMethod;
  readonly query?: QueryParams | undefined;
  readonly body?: unknown;
  readonly auth: boolean;
  readonly signal?: AbortSignal | undefined;
  readonly credentials?: RequestCredentials | undefined;
}

interface InFlightRefresh {
  readonly generation: number;
  readonly promise: Promise<void>;
}

function readConfiguredBaseUrl(): string | undefined {
  // Only a NEXT_PUBLIC_* value is readable here. Never read server secrets in
  // browser code. Next.js inlines this exact expression at build time.
  return process.env.NEXT_PUBLIC_API_BASE_URL;
}

export function resolveApiBaseUrl(raw: string | undefined = readConfiguredBaseUrl()): string {
  const trimmed = raw?.trim();
  if (trimmed === undefined || trimmed === '') {
    return DEFAULT_API_BASE_URL;
  }
  const normalized = trimmed.replace(/\/+$/, '');
  if (normalized === '') {
    return DEFAULT_API_BASE_URL;
  }
  if (normalized.startsWith('/') && !normalized.startsWith('//')) {
    return normalized;
  }
  if (/^https?:\/\/[^/?#\s]+(?:\/[^?#\s]*)?$/i.test(normalized)) {
    return normalized;
  }
  throw new Error(
    'NEXT_PUBLIC_API_BASE_URL must be an absolute http(s) URL or a same-origin path.',
  );
}

export function buildApiUrl(
  baseUrl: string,
  path: string,
  query?: QueryParams,
): string {
  const base = baseUrl.replace(/\/+$/, '');
  const pathPart = path.startsWith('/') ? path : `/${path}`;
  let url = `${base}${pathPart}`;
  if (query !== undefined) {
    const params = new URLSearchParams();
    const entries = Object.entries(query)
      .filter(([, value]) => value !== undefined && value !== null)
      .sort(([left], [right]) => left.localeCompare(right));
    for (const [key, value] of entries) {
      if (value === undefined || value === null) {
        continue;
      }
      params.append(key, String(value));
    }
    const serialized = params.toString();
    if (serialized !== '') {
      url += `?${serialized}`;
    }
  }
  return url;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted === true) {
    return true;
  }
  // Only treat an error as an abort when our own signal aborted. Errors from
  // the transport (including Playwright route.abort) must be classified as
  // network failures so callers can apply retry policies.
  return false;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted !== true) {
    return;
  }
  if (signal.reason instanceof Error) {
    throw signal.reason;
  }
  throw new DOMException('The operation was aborted.', 'AbortError');
}

function isAuthenticationRejection(error: ApiError): boolean {
  return error.status === 401 && error.code === AUTH_REJECTION_CODE;
}

export class ApiClient {
  readonly session: MemorySessionStore;
  readonly #baseUrl: string;
  readonly #fetchImpl: FetchLike | undefined;
  #inFlightRefresh: InFlightRefresh | null = null;

  constructor(options: ApiClientOptions = {}) {
    this.session = options.session ?? sessionStore;
    this.#baseUrl = resolveApiBaseUrl(options.baseUrl);
    this.#fetchImpl = options.fetchImpl;
  }

  /**
   * Raw refresh endpoint transport. It does not mutate the session or schedule
   * a retry. The client coordinator uses this only for its single-flight flow.
   */
  async refreshTokens(
    refreshToken: string,
    options: ApiCallOptions = {},
  ): Promise<SessionTokens & { readonly tokenType: 'Bearer' }> {
    const response = await this.#send({
      path: '/auth/refresh',
      method: 'POST',
      body: { refreshToken },
      auth: false,
      signal: options.signal,
    });
    const envelope = await this.#readSuccess<DataEnvelope<SessionTokens & { tokenType: 'Bearer' }>>(
      response,
    );
    return envelope.data;
  }

  async request<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
    const auth = options.auth ?? true;
    const retryOnAuth = options.retryOnAuth ?? true;
    const initialSession = this.session.getSnapshot();
    const generation = initialSession.generation;
    const usedAccessToken = initialSession.accessToken;
    const request: InternalRequest = {
      path,
      method: options.method ?? 'GET',
      query: options.query,
      body: options.body,
      auth,
      signal: options.signal,
      credentials: options.credentials,
    };

    try {
      return await this.#execute<T>(request);
    } catch (error) {
      if (
        !isApiError(error) ||
        !auth ||
        !retryOnAuth ||
        !isAuthenticationRejection(error) ||
        !this.session.isCurrentGeneration(generation)
      ) {
        throw error;
      }

      const current = this.session.getSnapshot();
      const alreadyRotated =
        current.accessToken !== null && current.accessToken !== usedAccessToken;
      if (!alreadyRotated) {
        const refreshed = await this.#refreshAfterUnauthorized(generation);
        if (!refreshed) {
          throw error;
        }
      }

      try {
        return await this.#execute<T>(request);
      } catch (retryError) {
        if (
          isApiError(retryError) &&
          isAuthenticationRejection(retryError) &&
          this.session.isCurrentGeneration(generation)
        ) {
          this.session.clearIfGeneration(generation);
        }
        throw retryError;
      }
    }
  }

  async #execute<T>(request: InternalRequest): Promise<T> {
    const response = await this.#send(request);
    return this.#readSuccess<T>(response);
  }

  async #send(request: InternalRequest): Promise<Response> {
    throwIfAborted(request.signal);

    const headers = new Headers();
    headers.set('Accept', 'application/json');
    if (request.body !== undefined) {
      headers.set('Content-Type', 'application/json');
    }
    if (request.auth) {
      const accessToken = this.session.getSnapshot().accessToken;
      if (accessToken !== null) {
        headers.set('Authorization', `Bearer ${accessToken}`);
      }
    }

    const init: RequestInit = {
      method: request.method,
      headers,
      cache: 'no-store',
      credentials: request.credentials ?? 'omit',
    };
    if (request.body !== undefined) {
      init.body = JSON.stringify(request.body);
    }
    if (request.signal !== undefined) {
      init.signal = request.signal;
    }

    const url = buildApiUrl(this.#baseUrl, request.path, request.query);
    const fetchImpl = this.#fetchImpl ?? fetch;
    try {
      return await fetchImpl(url, init);
    } catch (error) {
      if (isAbortError(error, request.signal)) {
        throw error;
      }
      throw new ApiError({
        status: 0,
        code: 'NETWORK_ERROR',
        serverMessage: 'Network request failed.',
      });
    }
  }

  async #readSuccess<T>(response: Response): Promise<T> {
    if (!response.ok) {
      throw await apiErrorFromResponse(response);
    }
    if (response.status === 204) {
      return undefined as T;
    }
    try {
      return (await response.json()) as T;
    } catch {
      throw new ApiError({
        status: response.status,
        code: 'INVALID_RESPONSE',
        serverMessage: 'The server returned an invalid response.',
        requestId: response.headers.get('x-request-id'),
      });
    }
  }

  async #refreshAfterUnauthorized(generation: number): Promise<boolean> {
    if (this.#inFlightRefresh?.generation === generation) {
      await this.#inFlightRefresh.promise;
      return this.#isUsableGeneration(generation);
    }

    const snapshot = this.session.getSnapshot();
    if (snapshot.generation !== generation || snapshot.refreshToken === null) {
      return false;
    }

    const promise = this.#performRefresh(generation, snapshot.refreshToken);
    const entry: InFlightRefresh = { generation, promise };
    this.#inFlightRefresh = entry;
    try {
      await promise;
      return this.#isUsableGeneration(generation);
    } finally {
      if (this.#inFlightRefresh?.promise === entry.promise) {
        this.#inFlightRefresh = null;
      }
    }
  }

  async #performRefresh(generation: number, refreshToken: string): Promise<void> {
    let tokens: SessionTokens;
    try {
      tokens = await this.refreshTokens(refreshToken);
    } catch (error) {
      // A failed refresh for the current session clears it. A stale failure
      // must not touch a newer login.
      this.session.clearIfGeneration(generation);
      throw error;
    }

    // A logout or new login may have happened while refresh was in flight.
    // Never overwrite that newer state and never resurrect a cleared session.
    if (!this.session.rotate(generation, tokens)) {
      throw new SessionSupersededError();
    }
  }

  #isUsableGeneration(generation: number): boolean {
    const current = this.session.getSnapshot();
    return current.generation === generation && current.accessToken !== null;
  }
}

export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  return new ApiClient(options);
}

/** Shared browser API client. Its session is memory-only. */
export const apiClient = new ApiClient();
