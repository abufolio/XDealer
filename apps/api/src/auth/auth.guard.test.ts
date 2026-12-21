import { UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';

import { AUTH_CONTEXT_KEY, requireAuthContext } from '../common/auth-context.js';
import { canonicalUuid } from '../common/uuid.js';
import {
  ACCESS_TOKEN_VERIFIER,
  UNCONFIGURED_ACCESS_TOKEN_VERIFIER,
  type AccessTokenVerifier,
  type VerifiedAccessTokenClaims,
} from './access-token-verifier.js';
import { AuthGuard } from './auth.guard.js';
import type { AuthRepository, SessionIdentityRow } from './auth.repository.js';

const SUB = '11111111-1111-4111-8111-111111111111';
const SID = '22222222-2222-4222-8222-222222222222';
const JTI = '33333333-3333-4333-8333-333333333333';
const NOW_SECONDS = 1_700_000_000;
const NOW = new Date(NOW_SECONDS * 1000);
const FUTURE = new Date((NOW_SECONDS + 3600) * 1000);
const TOKEN = 'signed-looking-token.marker-secret-token';

const VALID_CLAIMS: VerifiedAccessTokenClaims = {
  sub: SUB,
  sid: SID,
  iat: NOW_SECONDS - 60,
  exp: NOW_SECONDS + 300,
  iss: 'xdealer-api',
  aud: 'xdealer-api',
  client_id: 'xdealer-web',
  jti: JTI,
};

function sessionRow(overrides: Record<string, unknown> = {}): SessionIdentityRow {
  return {
    id: SID,
    userId: SUB,
    revokedAt: null,
    expiresAt: FUTURE,
    user: { id: SUB, status: 'active', deletedAt: null },
    ...overrides,
  } as SessionIdentityRow;
}

function makeContext(request: unknown, type: string = 'http'): ExecutionContext {
  return {
    getType: () => type,
    getHandler: () => function handler() {},
    getClass: () => class TestController {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

async function expectUnauthorized(action: () => Promise<unknown>): Promise<UnauthorizedException> {
  let caught: unknown;
  try {
    await action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(UnauthorizedException);
  const exception = caught as UnauthorizedException;
  expect(exception.getStatus()).toBe(401);
  expect(exception.getResponse()).toMatchObject({ code: 'AUTH_INVALID_TOKEN' });
  return exception;
}

function makeHarness(options: {
  publicRoute?: boolean;
  verifier?: AccessTokenVerifier | undefined;
  claims?: unknown;
  repoRow?: SessionIdentityRow | null;
  repoError?: Error;
  clock?: () => Date;
} = {}) {
  const reflector = {
    getAllAndOverride: vi.fn(() => options.publicRoute ?? false),
  } as unknown as Reflector;
  const repository = {
    findSessionIdentity: vi.fn(async () => {
      if (options.repoError !== undefined) {
        throw options.repoError;
      }
      return options.repoRow === undefined ? sessionRow() : options.repoRow;
    }),
  };
  const verifier: AccessTokenVerifier =
    'verifier' in options
      ? (options.verifier as AccessTokenVerifier)
      : ({
          verify: vi.fn(async () =>
            'claims' in options ? options.claims : VALID_CLAIMS,
          ),
        } as AccessTokenVerifier);
  const guard = new AuthGuard(
    reflector,
    repository as unknown as AuthRepository,
    options.clock ?? (() => NOW),
    verifier,
  );
  return { guard, repository, verifier, reflector };
}

describe('AuthGuard', () => {
  it('allows a route explicitly marked public without reading credentials', async () => {
    const { guard, repository, verifier } = makeHarness({ publicRoute: true });
    const context = makeContext({ headers: {} });

    await expect(guard.canActivate(context)).resolves.toBe(true);

    expect(repository.findSessionIdentity).not.toHaveBeenCalled();
    expect(verifier.verify).not.toHaveBeenCalled();
  });

  it('verifies a valid token, resolves an active session and attaches a frozen principal', async () => {
    const verify = vi.fn(async () => VALID_CLAIMS);
    const { guard, repository } = makeHarness({ verifier: { verify } });
    const request: Record<PropertyKey, unknown> = {
      headers: { authorization: `Bearer ${TOKEN}` },
    };

    await expect(guard.canActivate(makeContext(request))).resolves.toBe(true);

    expect(verify).toHaveBeenCalledWith(TOKEN);
    expect(repository.findSessionIdentity).toHaveBeenCalledWith(SID, SUB);

    const descriptor = Object.getOwnPropertyDescriptor(request, AUTH_CONTEXT_KEY);
    expect(descriptor).toBeDefined();
    expect(descriptor?.enumerable).toBe(false);
    expect(descriptor?.writable).toBe(false);
    expect(descriptor?.configurable).toBe(false);
    expect(Object.isFrozen(descriptor?.value)).toBe(true);
    expect(requireAuthContext(request)).toEqual({ userId: SUB, sessionId: SID });
  });

  it.each([
    ['missing headers', {}],
    ['null headers', { headers: null }],
    ['missing authorization', { headers: {} }],
    ['array authorization', { headers: { authorization: [`Bearer ${TOKEN}`] } }],
    ['number authorization', { headers: { authorization: 42 } }],
    ['empty bearer', { headers: { authorization: 'Bearer ' } }],
    ['missing token', { headers: { authorization: 'Bearer' } }],
    ['wrong scheme case', { headers: { authorization: `bearer ${TOKEN}` } }],
    ['Basic scheme', { headers: { authorization: 'Basic dXNlcjpwYXNz' } }],
    ['trailing content', { headers: { authorization: `Bearer ${TOKEN} extra` } }],
    ['whitespace in token', { headers: { authorization: 'Bearer a b' } }],
    ['oversized token', { headers: { authorization: `Bearer ${'a'.repeat(8193)}` } }],
    ['comma-joined duplicate headers', { headers: { authorization: `Bearer a, Bearer ${TOKEN}` } }],
  ])('rejects %s with 401 before calling the verifier', async (_name, request) => {
    const { guard, repository, verifier } = makeHarness();
    const exception = await expectUnauthorized(() =>
      guard.canActivate(makeContext(request)),
    );

    expect(verifier.verify).not.toHaveBeenCalled();
    expect(repository.findSessionIdentity).not.toHaveBeenCalled();
    expect(JSON.stringify(exception.getResponse())).not.toContain(TOKEN);
  });

  it('does not authenticate from arbitrary identity headers, query or body', async () => {
    const { guard, verifier } = makeHarness();
    const request = {
      headers: {
        'x-user-id': SUB,
        'x-session-id': SID,
        'x-company-id': '33333333-3333-4333-8333-333333333333',
        'x-role': 'super_admin',
      },
      query: { access_token: TOKEN },
      body: { userId: SUB, role: 'super_admin' },
    };

    await expectUnauthorized(() => guard.canActivate(makeContext(request)));
    expect(verifier.verify).not.toHaveBeenCalled();
  });

  it('fails closed without an approved verifier implementation', async () => {
    const { guard, repository } = makeHarness({
      verifier: UNCONFIGURED_ACCESS_TOKEN_VERIFIER,
    });

    await expectUnauthorized(() =>
      guard.canActivate(makeContext({ headers: { authorization: `Bearer ${TOKEN}` } })),
    );
    expect(repository.findSessionIdentity).not.toHaveBeenCalled();
  });

  it('fails closed when no verifier is injected', async () => {
    const { repository } = makeHarness();
    const original = ACCESS_TOKEN_VERIFIER;
    expect(typeof original).toBe('symbol');

    const guardWithoutVerifier = new AuthGuard(
      { getAllAndOverride: vi.fn(() => false) } as unknown as Reflector,
      repository as unknown as AuthRepository,
      () => NOW,
    );

    await expectUnauthorized(() =>
      guardWithoutVerifier.canActivate(
        makeContext({ headers: { authorization: `Bearer ${TOKEN}` } }),
      ),
    );
    expect(repository.findSessionIdentity).not.toHaveBeenCalled();
  });

  it.each([
    ['null result', null],
    ['undefined result', undefined],
    ['string result', 'claims'],
    ['array result', []],
    ['boolean result', true],
  ])('rejects a malformed verifier result (%s)', async (_name, claims) => {
    const { guard, repository } = makeHarness({ claims });
    await expectUnauthorized(() =>
      guard.canActivate(makeContext({ headers: { authorization: `Bearer ${TOKEN}` } })),
    );
    expect(repository.findSessionIdentity).not.toHaveBeenCalled();
  });

  it('rejects when the verifier throws or rejects', async () => {
    const throwing = makeHarness({
      verifier: {
        verify() {
          throw new Error(`verifier failure ${TOKEN}`);
        },
      },
    });
    const rejecting = makeHarness({
      verifier: {
        async verify() {
          throw new Error(`verifier failure ${TOKEN}`);
        },
      },
    });
    const request = { headers: { authorization: `Bearer ${TOKEN}` } };

    await expectUnauthorized(() => throwing.guard.canActivate(makeContext(request)));
    await expectUnauthorized(() => rejecting.guard.canActivate(makeContext(request)));
  });

  it('rejects a verifier whose verify property is not callable', async () => {
    const { guard } = makeHarness({ verifier: {} as AccessTokenVerifier });
    await expectUnauthorized(() =>
      guard.canActivate(makeContext({ headers: { authorization: `Bearer ${TOKEN}` } })),
    );
  });

  it('rejects claims with accessor properties without invoking getters', async () => {
    const getter = vi.fn(() => SUB);
    const claims: Record<string, unknown> = { ...VALID_CLAIMS };
    Object.defineProperty(claims, 'sub', { get: getter, enumerable: true });
    const { guard } = makeHarness({ claims });

    await expectUnauthorized(() =>
      guard.canActivate(makeContext({ headers: { authorization: `Bearer ${TOKEN}` } })),
    );
    expect(getter).not.toHaveBeenCalled();
  });

  it.each([
    ['invalid sub', { ...VALID_CLAIMS, sub: 'user-1' }],
    ['missing sub', { sid: SID, iat: VALID_CLAIMS.iat, exp: VALID_CLAIMS.exp, iss: 'xdealer-api' }],
    ['invalid sid', { ...VALID_CLAIMS, sid: 'session-1' }],
    ['missing iss', { ...VALID_CLAIMS, iss: undefined }],
    ['empty iss', { ...VALID_CLAIMS, iss: '   ' }],
    ['oversized iss', { ...VALID_CLAIMS, iss: 'i'.repeat(256) }],
    ['string iat', { ...VALID_CLAIMS, iat: '1' }],
    ['float iat', { ...VALID_CLAIMS, iat: 1.5 }],
    ['negative iat', { ...VALID_CLAIMS, iat: -1 }],
    ['future iat', { ...VALID_CLAIMS, iat: NOW_SECONDS + 61 }],
    ['string exp', { ...VALID_CLAIMS, exp: String(NOW_SECONDS + 100) }],
    ['expired exp', { ...VALID_CLAIMS, exp: NOW_SECONDS - 61 }],
    ['exp before iat', { ...VALID_CLAIMS, iat: NOW_SECONDS, exp: NOW_SECONDS }],
  ])('rejects malformed or expired claims: %s', async (_name, claims) => {
    const { guard, repository } = makeHarness({ claims });
    await expectUnauthorized(() =>
      guard.canActivate(makeContext({ headers: { authorization: `Bearer ${TOKEN}` } })),
    );
    expect(repository.findSessionIdentity).not.toHaveBeenCalled();
  });

  it('canonicalizes uppercase UUID claims before session lookup and attachment', async () => {
    const claims = {
      ...VALID_CLAIMS,
      sub: SUB.toUpperCase(),
      sid: SID.toUpperCase(),
    };
    const { guard, repository } = makeHarness({ claims });
    const request = { headers: { authorization: `Bearer ${TOKEN}` } };

    await expect(guard.canActivate(makeContext(request))).resolves.toBe(true);

    expect(repository.findSessionIdentity).toHaveBeenCalledWith(SID, SUB);
    expect(requireAuthContext(request)).toEqual({ userId: SUB, sessionId: SID });
    expect(canonicalUuid(SUB)).toBe(SUB);
  });

  it('rejects a non-HTTP execution context', async () => {
    const { guard, repository } = makeHarness();
    await expectUnauthorized(() => guard.canActivate(makeContext(null, 'rpc')));
    expect(repository.findSessionIdentity).not.toHaveBeenCalled();
  });

  it('rejects an invalid clock value', async () => {
    const { guard, repository } = makeHarness({ clock: () => new Date('invalid') });
    await expectUnauthorized(() =>
      guard.canActivate(makeContext({ headers: { authorization: `Bearer ${TOKEN}` } })),
    );
    expect(repository.findSessionIdentity).not.toHaveBeenCalled();
  });

  it.each([
    ['missing session', null],
    ['revoked session', sessionRow({ revokedAt: NOW })],
    ['expired session', sessionRow({ expiresAt: NOW })],
    ['past session', sessionRow({ expiresAt: new Date(NOW.getTime() - 1) })],
    ['invalid session expiry', sessionRow({ expiresAt: new Date('invalid') })],
    ['mismatched session id', sessionRow({ id: '33333333-3333-4333-8333-333333333333' })],
    ['mismatched session user', sessionRow({ userId: '33333333-3333-4333-8333-333333333333' })],
    ['blocked user', sessionRow({ user: { id: SUB, status: 'blocked', deletedAt: null } })],
    ['deleted status user', sessionRow({ user: { id: SUB, status: 'deleted', deletedAt: NOW } })],
    ['soft-deleted user', sessionRow({ user: { id: SUB, status: 'active', deletedAt: NOW } })],
    ['unknown user status', sessionRow({ user: { id: SUB, status: 'pending', deletedAt: null } })],
    ['mismatched user id', sessionRow({ user: { id: '33333333-3333-4333-8333-333333333333', status: 'active', deletedAt: null } })],
    ['missing user object', sessionRow({ user: null })],
  ])('rejects an invalid persisted identity: %s', async (_name, row) => {
    const { guard } = makeHarness({ repoRow: row });
    const request: Record<PropertyKey, unknown> = {
      headers: { authorization: `Bearer ${TOKEN}` },
    };

    await expectUnauthorized(() => guard.canActivate(makeContext(request)));
    expect(Object.prototype.hasOwnProperty.call(request, AUTH_CONTEXT_KEY)).toBe(false);
  });

  it('fails closed when the repository throws', async () => {
    const { guard } = makeHarness({ repoError: new Error('database unavailable') });
    await expectUnauthorized(() =>
      guard.canActivate(makeContext({ headers: { authorization: `Bearer ${TOKEN}` } })),
    );
  });

  it('does not overwrite a pre-attached auth context', async () => {
    const { guard, verifier } = makeHarness();
    const existing = { userId: '33333333-3333-4333-8333-333333333333', sessionId: SID };
    const request: Record<PropertyKey, unknown> = {
      headers: { authorization: `Bearer ${TOKEN}` },
      [AUTH_CONTEXT_KEY]: existing,
    };

    await expectUnauthorized(() => guard.canActivate(makeContext(request)));
    expect(verifier.verify).not.toHaveBeenCalled();
    expect(request[AUTH_CONTEXT_KEY]).toBe(existing);
  });

  it('never includes the token in the error response', async () => {
    const { guard } = makeHarness({ repoRow: null });
    const exception = await expectUnauthorized(() =>
      guard.canActivate(makeContext({ headers: { authorization: `Bearer ${TOKEN}` } })),
    );
    expect(JSON.stringify(exception.getResponse())).not.toContain(TOKEN);
  });
});

describe('AuthGuard hardening', () => {
  it('rejects verifier results missing required claims', async () => {
    const { guard } = makeHarness({ claims: { sub: SUB, sid: SID, iat: NOW_SECONDS - 60, exp: NOW_SECONDS + 300, iss: 'xdealer-api' } });
    const context = makeContext({ headers: { authorization: 'Bearer token' } });
    await expectUnauthorized(() => guard.canActivate(context));
  });

  it('rejects malformed verifier results', async () => {
    const { guard } = makeHarness({ claims: 'not-an-object' });
    const context = makeContext({ headers: { authorization: 'Bearer token' } });
    await expectUnauthorized(() => guard.canActivate(context));
  });

  it('rejects verifier exceptions', async () => {
    const verifier = { verify: vi.fn(async () => { throw new Error('boom'); }) };
    const { guard } = makeHarness({ verifier });
    const context = makeContext({ headers: { authorization: 'Bearer token' } });
    await expectUnauthorized(() => guard.canActivate(context));
  });

  it('rejects noncanonical UUID claims', async () => {
    const { guard } = makeHarness({ claims: { ...VALID_CLAIMS, sub: 'NOT-A-UUID' } });
    const context = makeContext({ headers: { authorization: 'Bearer token' } });
    await expectUnauthorized(() => guard.canActivate(context));
  });
});
