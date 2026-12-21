import 'reflect-metadata';

import { describe, expect, it, vi } from 'vitest';

import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { attachAuthContext } from '../common/auth-context.js';
import type { AuthorizationProvider } from '../common/authorization.js';
import {
  AUTHENTICATED_ONLY_KEY,
  AuthenticatedOnly,
  REQUIRE_PERMISSION_KEY,
  RequirePermission,
} from '../common/permissions.decorator.js';
import { PermissionsGuard } from './permissions.guard.js';
import { IS_PUBLIC_KEY, Public } from './public.decorator.js';

const ALICE = '11111111-1111-4111-8111-111111111111';
const SESSION = '22222222-2222-4222-8222-222222222222';
const COMPANY_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COMPANY_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const PRINCIPAL = { userId: ALICE, sessionId: SESSION };

function makeContext(
  handler: unknown,
  request: unknown = {},
  options: { controller?: unknown; type?: string } = {},
): ExecutionContext {
  const controller = options.controller ?? class TestController {};
  return {
    getType: () => options.type ?? 'http',
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

function metadataRoute(metadata: unknown, value: unknown = metadata): () => void {
  const handler = function handler(): void {};
  Reflect.defineMetadata(metadata, value, handler);
  return handler;
}

function authenticatedRequest(extra: Record<string, unknown> = {}): Record<PropertyKey, unknown> {
  const request: Record<PropertyKey, unknown> = { ...extra };
  attachAuthContext(request, PRINCIPAL);
  return request;
}

function makeProvider(
  decision: unknown = { allowed: true },
): AuthorizationProvider & { authorize: ReturnType<typeof vi.fn> } {
  return {
    authorize: vi.fn(async () => decision),
  } as unknown as AuthorizationProvider & { authorize: ReturnType<typeof vi.fn> };
}

async function expectUnauthorized(action: () => Promise<unknown>): Promise<void> {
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
}

async function expectForbidden(action: () => Promise<unknown>): Promise<void> {
  let caught: unknown;
  try {
    await action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ForbiddenException);
  expect((caught as ForbiddenException).getStatus()).toBe(403);
}

describe('permission decorators', () => {
  class DecoratedController {
    @RequirePermission('dealer:staff_manage', {
      scope: 'company',
      companyParam: 'companyId',
    })
    company(): void {}

    @RequirePermission('role:manage', { scope: 'platform' })
    platform(): void {}

    @AuthenticatedOnly()
    authenticatedOnly(): void {}

    @Public()
    open(): void {}
  }

  it('attaches frozen, exact metadata for typed decorators', () => {
    const company = Reflect.getMetadata(
      REQUIRE_PERMISSION_KEY,
      DecoratedController.prototype.company,
    );
    expect(company).toEqual({
      permission: 'dealer:staff_manage',
      scope: 'company',
      companyParam: 'companyId',
    });
    expect(Object.isFrozen(company)).toBe(true);

    expect(
      Reflect.getMetadata(REQUIRE_PERMISSION_KEY, DecoratedController.prototype.platform),
    ).toEqual({ permission: 'role:manage', scope: 'platform' });
    expect(
      Reflect.getMetadata(AUTHENTICATED_ONLY_KEY, DecoratedController.prototype.authenticatedOnly),
    ).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, DecoratedController.prototype.open)).toBe(true);
  });
});

describe('PermissionsGuard', () => {
  it('returns 401 when the authenticated principal is missing', async () => {
    const provider = makeProvider();
    const guard = new PermissionsGuard(new Reflector(), provider);
    const handler = metadataRoute(REQUIRE_PERMISSION_KEY, {
      permission: 'dealer:staff_manage',
      scope: 'company',
      companyParam: 'companyId',
    });
    const context = makeContext(handler, { params: { companyId: COMPANY_A } });

    await expectUnauthorized(() => guard.canActivate(context));
    expect(provider.authorize).not.toHaveBeenCalled();
  });

  it('denies an authenticated route with missing permission metadata', async () => {
    const provider = makeProvider();
    const guard = new PermissionsGuard(new Reflector(), provider);
    const context = makeContext(function handler(): void {}, authenticatedRequest());

    await expectForbidden(() => guard.canActivate(context));
    expect(provider.authorize).not.toHaveBeenCalled();
  });

  it('allows an explicitly authenticated-only route with no permission contract', async () => {
    const provider = makeProvider();
    const guard = new PermissionsGuard(new Reflector(), provider);
    const handler = metadataRoute(AUTHENTICATED_ONLY_KEY, true);

    await expect(
      guard.canActivate(makeContext(handler, authenticatedRequest())),
    ).resolves.toBe(true);
    expect(provider.authorize).not.toHaveBeenCalled();
  });

  it('denies a malformed authenticated-only marker', async () => {
    const provider = makeProvider();
    const guard = new PermissionsGuard(new Reflector(), provider);
    const handler = metadataRoute(AUTHENTICATED_ONLY_KEY, false);

    await expectForbidden(() =>
      guard.canActivate(makeContext(handler, authenticatedRequest())),
    );
  });

  it('allows a valid platform permission and passes companyId null regardless of client context', async () => {
    const provider = makeProvider({ allowed: true });
    const guard = new PermissionsGuard(new Reflector(), provider);
    const handler = metadataRoute(REQUIRE_PERMISSION_KEY, {
      permission: 'role:manage',
      scope: 'platform',
    });
    const request = authenticatedRequest({
      headers: { 'x-company-id': COMPANY_A },
      params: { companyId: COMPANY_A },
      query: { companyId: COMPANY_A },
      body: { companyId: COMPANY_A },
    });

    await expect(guard.canActivate(makeContext(handler, request))).resolves.toBe(true);
    expect(provider.authorize).toHaveBeenCalledWith({
      actorUserId: ALICE,
      permission: 'role:manage',
      companyId: null,
    });
  });

  it('allows a valid company permission from the canonical route parameter only', async () => {
    const provider = makeProvider({ allowed: true });
    const guard = new PermissionsGuard(new Reflector(), provider);
    const handler = metadataRoute(REQUIRE_PERMISSION_KEY, {
      permission: 'dealer:staff_manage',
      scope: 'company',
      companyParam: 'companyId',
    });
    const request = authenticatedRequest({
      headers: { 'x-company-id': COMPANY_B, 'x-user-id': ALICE },
      params: { companyId: COMPANY_A.toUpperCase() },
      query: { companyId: COMPANY_B, actorUserId: COMPANY_B },
      body: { companyId: COMPANY_B, userId: COMPANY_B },
    });

    await expect(guard.canActivate(makeContext(handler, request))).resolves.toBe(true);
    expect(provider.authorize).toHaveBeenCalledWith({
      actorUserId: ALICE,
      permission: 'dealer:staff_manage',
      companyId: COMPANY_A,
    });
    expect(provider.authorize).toHaveBeenCalledTimes(1);
  });

  it('denies a permission decision that is not allowed', async () => {
    const provider = makeProvider({ allowed: false });
    const guard = new PermissionsGuard(new Reflector(), provider);
    const handler = metadataRoute(REQUIRE_PERMISSION_KEY, {
      permission: 'unknown:permission',
      scope: 'platform',
    });

    await expectForbidden(() =>
      guard.canActivate(makeContext(handler, authenticatedRequest())),
    );
    expect(provider.authorize).toHaveBeenCalledWith({
      actorUserId: ALICE,
      permission: 'unknown:permission',
      companyId: null,
    });
  });

  it('denies malformed permission metadata shapes', async () => {
    const malformed: readonly unknown[] = [
      null,
      [],
      { permission: 'dealer:staff_manage', scope: 'unknown' },
      { permission: 'Dealer:StaffManage', scope: 'platform' },
      { permission: 'dealer:staff_manage', scope: 'platform', companyParam: 'companyId' },
      { permission: 'dealer:staff_manage', scope: 'platform', extra: true },
      { permission: 'dealer:staff_manage', scope: 'company' },
      { permission: 'dealer:staff_manage', scope: 'company', companyParam: '' },
      { permission: 'dealer:staff_manage', scope: 'company', companyParam: 'company-id' },
      { permission: 'dealer:staff_manage', scope: 'company', companyParam: 'companyId', extra: 1 },
      { permission: 42, scope: 'platform' },
    ];

    for (const value of malformed) {
      const provider = makeProvider();
      const guard = new PermissionsGuard(new Reflector(), provider);
      const handler = metadataRoute(REQUIRE_PERMISSION_KEY, value);
      const request = authenticatedRequest({ params: { companyId: COMPANY_A } });

      await expectForbidden(() => guard.canActivate(makeContext(handler, request)));
      expect(provider.authorize).not.toHaveBeenCalled();
    }
  });

  it('denies accessor-backed permission metadata without invoking the getter', async () => {
    const provider = makeProvider();
    const guard = new PermissionsGuard(new Reflector(), provider);
    let getterCalled = false;
    const metadata: Record<string, unknown> = { scope: 'platform' };
    Object.defineProperty(metadata, 'permission', {
      enumerable: true,
      get() {
        getterCalled = true;
        return 'role:manage';
      },
    });
    const handler = metadataRoute(REQUIRE_PERMISSION_KEY, metadata);

    await expectForbidden(() =>
      guard.canActivate(makeContext(handler, authenticatedRequest())),
    );
    expect(getterCalled).toBe(false);
    expect(provider.authorize).not.toHaveBeenCalled();
  });

  it('fails closed when the authorization provider throws', async () => {
    const provider = { authorize: vi.fn(async () => Promise.reject(new Error('provider down'))) };
    const guard = new PermissionsGuard(new Reflector(), provider);
    const handler = metadataRoute(REQUIRE_PERMISSION_KEY, {
      permission: 'dealer:staff_manage',
      scope: 'company',
      companyParam: 'companyId',
    });

    await expectForbidden(() =>
      guard.canActivate(
        makeContext(handler, authenticatedRequest({ params: { companyId: COMPANY_A } })),
      ),
    );
  });

  it('fails closed when the authorization provider returns malformed decisions', async () => {
    const decisions: readonly unknown[] = [
      null,
      true,
      'allowed',
      { allowed: 'true' },
      {},
      undefined,
    ];
    for (const decision of decisions) {
      const provider = {
        authorize: vi.fn(async () => decision),
      } as unknown as AuthorizationProvider;
      const guard = new PermissionsGuard(new Reflector(), provider);
      const handler = metadataRoute(REQUIRE_PERMISSION_KEY, {
        permission: 'dealer:staff_manage',
        scope: 'company',
        companyParam: 'companyId',
      });

      await expectForbidden(() =>
        guard.canActivate(
          makeContext(handler, authenticatedRequest({ params: { companyId: COMPANY_A } })),
        ),
      );
    }
  });

  it('fails closed when no authorization provider is wired', async () => {
    const guard = new PermissionsGuard(new Reflector());
    const handler = metadataRoute(REQUIRE_PERMISSION_KEY, {
      permission: 'dealer:staff_manage',
      scope: 'company',
      companyParam: 'companyId',
    });

    await expectForbidden(() =>
      guard.canActivate(
        makeContext(handler, authenticatedRequest({ params: { companyId: COMPANY_A } })),
      ),
    );
  });

  it('denies company scope when the route parameter is missing, invalid or params are absent', async () => {
    const provider = makeProvider();
    const guard = new PermissionsGuard(new Reflector(), provider);
    const handler = metadataRoute(REQUIRE_PERMISSION_KEY, {
      permission: 'dealer:staff_manage',
      scope: 'company',
      companyParam: 'companyId',
    });

    for (const request of [
      authenticatedRequest({}),
      authenticatedRequest({ params: {} }),
      authenticatedRequest({ params: { companyId: 'not-a-uuid' } }),
      authenticatedRequest({ params: null }),
      authenticatedRequest({ params: [] }),
      authenticatedRequest({ query: { companyId: COMPANY_A }, body: { companyId: COMPANY_A } }),
    ]) {
      await expectForbidden(() => guard.canActivate(makeContext(handler, request)));
    }
    expect(provider.authorize).not.toHaveBeenCalled();
  });

  it('allows public routes without a principal or provider call', async () => {
    const provider = makeProvider();
    const guard = new PermissionsGuard(new Reflector(), provider);
    const handler = metadataRoute(IS_PUBLIC_KEY, true);

    await expect(guard.canActivate(makeContext(handler, {}))).resolves.toBe(true);
    expect(provider.authorize).not.toHaveBeenCalled();
  });

  it('denies conflicting public and authorization metadata', async () => {
    const provider = makeProvider();
    const guard = new PermissionsGuard(new Reflector(), provider);
    const handler = metadataRoute(IS_PUBLIC_KEY, true);
    const controller = class ConflictingController {};
    Reflect.defineMetadata(
      REQUIRE_PERMISSION_KEY,
      { permission: 'role:manage', scope: 'platform' },
      controller,
    );

    await expectForbidden(() =>
      guard.canActivate(makeContext(handler, {}, { controller })),
    );
    expect(provider.authorize).not.toHaveBeenCalled();
  });

  it('denies conflicting permission and authenticated-only metadata', async () => {
    const provider = makeProvider();
    const guard = new PermissionsGuard(new Reflector(), provider);
    const handler = metadataRoute(REQUIRE_PERMISSION_KEY, {
      permission: 'role:manage',
      scope: 'platform',
    });
    const controller = class ConflictingController {};
    Reflect.defineMetadata(AUTHENTICATED_ONLY_KEY, true, controller);

    await expectForbidden(() =>
      guard.canActivate(makeContext(handler, authenticatedRequest(), { controller })),
    );
    expect(provider.authorize).not.toHaveBeenCalled();
  });

  it('denies non-HTTP execution contexts', async () => {
    const guard = new PermissionsGuard(new Reflector(), makeProvider());

    await expectForbidden(() =>
      guard.canActivate(makeContext(function handler(): void {}, {}, { type: 'rpc' })),
    );
  });
});
