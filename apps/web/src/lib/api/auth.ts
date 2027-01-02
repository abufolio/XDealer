import {
  apiClient,
  type ApiClient,
  type ApiMethodOptions,
} from './client';
import type { DataEnvelope } from './contracts';
import type { AuthMeResult } from '../../features/admin/types';

export interface RequestOtpInput {
  readonly phone: string;
}

export interface RequestOtpResult {
  readonly expiresIn: number;
}

export interface VerifyOtpInput {
  readonly phone: string;
  readonly code: string;
}

export interface VerifyOtpResult {
  readonly grant: string;
  readonly expiresIn: number;
}

export interface CompleteRegistrationInput {
  readonly grant: string;
  readonly fullName?: string | undefined;
}

export interface IssuedTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly tokenType: 'Bearer';
  readonly expiresIn: number;
}

function resolveClient(options?: ApiMethodOptions): ApiClient {
  return options?.client ?? apiClient;
}

/** `POST /auth/otp/request` — public. Does not establish a session. */
export async function requestOtp(
  input: RequestOtpInput,
  options?: ApiMethodOptions,
): Promise<RequestOtpResult> {
  const client = resolveClient(options);
  const response = await client.request<DataEnvelope<RequestOtpResult>>('/auth/otp/request', {
    method: 'POST',
    body: { phone: input.phone },
    auth: false,
    retryOnAuth: false,
    signal: options?.signal,
  });
  return response.data;
}

/** `POST /auth/otp/verify` — public. Returns a short-lived verification grant. */
export async function verifyOtp(
  input: VerifyOtpInput,
  options?: ApiMethodOptions,
): Promise<VerifyOtpResult> {
  const client = resolveClient(options);
  const response = await client.request<DataEnvelope<VerifyOtpResult>>('/auth/otp/verify', {
    method: 'POST',
    body: { phone: input.phone, code: input.code },
    auth: false,
    retryOnAuth: false,
    signal: options?.signal,
  });
  return response.data;
}

/**
 * `GET /auth/me` — authenticated self-profile with allowlisted effective
 * platform dealer capabilities. The response is validated by the caller.
 */
export async function getAuthMe(options?: ApiMethodOptions): Promise<AuthMeResult> {
  const client = resolveClient(options);
  const response = await client.request<DataEnvelope<AuthMeResult>>('/auth/me', {
    method: 'GET',
    auth: true,
    retryOnAuth: true,
    signal: options?.signal,
  });
  return response.data;
}

/**
 * `POST /auth/complete` — public. Exchanges a verification grant for tokens.
 * The returned tokens are not persisted; the caller decides whether to call
 * `session.establish` (which is still memory-only).
 */
export async function completeRegistration(
  input: CompleteRegistrationInput,
  options?: ApiMethodOptions,
): Promise<IssuedTokens> {
  const client = resolveClient(options);
  const body: Record<string, unknown> = { grant: input.grant };
  if (input.fullName !== undefined) {
    body['fullName'] = input.fullName;
  }
  const response = await client.request<DataEnvelope<IssuedTokens>>('/auth/complete', {
    method: 'POST',
    body,
    auth: false,
    retryOnAuth: false,
    signal: options?.signal,
  });
  return response.data;
}

/**
 * `POST /auth/refresh` — public, body carries the current refresh token.
 * This function is transport only; the client coordinator uses it for
 * single-flight rotation and session updates.
 */
export async function refresh(
  refreshToken: string,
  options?: ApiMethodOptions,
): Promise<IssuedTokens> {
  const client = resolveClient(options);
  return client.refreshTokens(refreshToken, { signal: options?.signal });
}

/**
 * `POST /auth/logout` — authenticated, 204. Clears the local memory session
 * bound to the generation that started the request, even if the HTTP call
 * fails, so a stale token is not kept after an explicit logout.
 */
export async function logout(options?: ApiMethodOptions): Promise<void> {
  const client = resolveClient(options);
  const generation = client.session.getGeneration();
  try {
    await client.request<void>('/auth/logout', {
      method: 'POST',
      auth: true,
      retryOnAuth: true,
      signal: options?.signal,
    });
  } finally {
    client.session.clearIfGeneration(generation);
  }
}

export interface CreateTelegramChallengeInput {
  readonly phone: string;
}

export interface CreateTelegramChallengeResult {
  readonly challengeId: string;
  readonly expiresIn: number;
  readonly botDeepLink: string;
}

export interface TelegramChallengeStatusResult {
  readonly status: string;
  readonly expiresIn: number;
}

/** `POST /auth/telegram/challenges` — public. Uses an HttpOnly browser binding cookie. */
export async function createTelegramChallenge(
  input: CreateTelegramChallengeInput,
  options?: ApiMethodOptions,
): Promise<CreateTelegramChallengeResult> {
  const client = resolveClient(options);
  const response = await client.request<DataEnvelope<CreateTelegramChallengeResult>>(
    '/auth/telegram/challenges',
    {
      method: 'POST',
      body: { phone: input.phone },
      auth: false,
      retryOnAuth: false,
      credentials: 'include',
      signal: options?.signal,
    },
  );
  return response.data;
}

/** `GET /auth/telegram/challenges/:id/status` — public. Requires the binding cookie. */
export async function getTelegramChallengeStatus(
  challengeId: string,
  options?: ApiMethodOptions,
): Promise<TelegramChallengeStatusResult> {
  const client = resolveClient(options);
  const response = await client.request<DataEnvelope<TelegramChallengeStatusResult>>(
    `/auth/telegram/challenges/${encodeURIComponent(challengeId)}/status`,
    {
      method: 'GET',
      auth: false,
      retryOnAuth: false,
      credentials: 'include',
      signal: options?.signal,
    },
  );
  return response.data;
}

/** `POST /auth/telegram/complete` — public. Requires the binding cookie. */
export async function completeTelegramChallenge(
  input: { readonly challengeId: string; readonly fullName?: string },
  options?: ApiMethodOptions,
): Promise<IssuedTokens> {
  const client = resolveClient(options);
  const body: Record<string, unknown> = { challengeId: input.challengeId };
  if (input.fullName !== undefined) {
    body['fullName'] = input.fullName;
  }
  const response = await client.request<DataEnvelope<IssuedTokens>>('/auth/telegram/complete', {
    method: 'POST',
    body,
    auth: false,
    retryOnAuth: false,
    credentials: 'include',
    signal: options?.signal,
  });
  return response.data;
}
