import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import {
  requireAuthorization,
  type AuthorizationProvider,
  type AuthorizationRequest,
} from './authorization.js';

const REQUEST: AuthorizationRequest = {
  actorUserId: '11111111-1111-4111-8111-111111111111',
  permission: 'dealer:staff_manage',
  companyId: '33333333-3333-4333-8333-333333333333',
};

async function expectForbidden(action: () => Promise<void>): Promise<void> {
  let caught: unknown;
  try {
    await action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ForbiddenException);
  expect((caught as ForbiddenException).getStatus()).toBe(403);
}

describe('requireAuthorization', () => {
  it('accepts an own data property allowed: true', async () => {
    const authorize = vi.fn().mockReturnValue({ allowed: true });

    await expect(
      requireAuthorization({ authorize } as AuthorizationProvider, REQUEST),
    ).resolves.toBeUndefined();

    expect(authorize).toHaveBeenCalledOnce();
    expect(authorize).toHaveBeenCalledWith(REQUEST);
  });

  it('preserves the provider as the authorize method receiver', async () => {
    const provider = {
      tag: 'provider',
      authorize(this: { tag: string }) {
        expect(this.tag).toBe('provider');
        return { allowed: true };
      },
    };

    await expect(requireAuthorization(provider, REQUEST)).resolves.toBeUndefined();
  });

  it.each([
    ['missing provider (undefined)', undefined],
    ['missing provider (null)', null],
  ])('denies a %s', async (_name, provider) => {
    await expectForbidden(() =>
      requireAuthorization(provider as AuthorizationProvider | undefined, REQUEST),
    );
  });

  it.each([
    ['function provider', () => ({ allowed: true })],
    ['number provider', 42],
    ['string provider', 'provider'],
  ])('denies a malformed %s without callable authorize', async (_name, provider) => {
    await expectForbidden(() =>
      requireAuthorization(provider as unknown as AuthorizationProvider, REQUEST),
    );
  });

  it.each([
    ['empty object provider', {}],
    ['null authorize', { authorize: null }],
    ['boolean authorize', { authorize: true }],
    ['string authorize', { authorize: 'authorize' }],
  ])('denies a provider with %s', async (_name, provider) => {
    await expectForbidden(() =>
      requireAuthorization(provider as unknown as AuthorizationProvider, REQUEST),
    );
  });

  it('denies a provider whose authorize getter throws', async () => {
    const provider = {
      get authorize(): AuthorizationProvider['authorize'] {
        throw new Error('authorize getter failed');
      },
    };

    await expectForbidden(() => requireAuthorization(provider, REQUEST));
  });

  it('denies a provider proxy whose get trap throws', async () => {
    const provider = new Proxy(
      {},
      {
        get() {
          throw new Error('get trap failed');
        },
      },
    );

    await expectForbidden(() =>
      requireAuthorization(provider as unknown as AuthorizationProvider, REQUEST),
    );
  });

  it('denies when the provider throws an exception', async () => {
    const provider: AuthorizationProvider = {
      authorize() {
        throw new Error('authorization service down');
      },
    };

    await expectForbidden(() => requireAuthorization(provider, REQUEST));
  });

  it('denies when the provider promise rejects', async () => {
    const provider: AuthorizationProvider = {
      async authorize() {
        throw new Error('authorization service down');
      },
    };

    await expectForbidden(() => requireAuthorization(provider, REQUEST));
  });

  it.each([
    ['null decision', null],
    ['undefined decision', undefined],
    ['boolean true decision', true],
    ['boolean false decision', false],
    ['number decision', 1],
    ['string decision', 'allowed'],
    ['bigint decision', 1n],
    ['symbol decision', Symbol('allowed')],
    ['empty object decision', {}],
    ['allowed false', { allowed: false }],
    ['allowed 1', { allowed: 1 }],
    ['allowed "true"', { allowed: 'true' }],
    ['allowed truthy object', { allowed: { value: true } }],
  ])('denies a malformed decision (%s)', async (_name, decision) => {
    const provider: AuthorizationProvider = {
      authorize: () => decision as never,
    };

    await expectForbidden(() => requireAuthorization(provider, REQUEST));
  });

  it('denies an inherited allowed: true property', async () => {
    const decision = Object.create({ allowed: true }) as { allowed: boolean };
    const provider: AuthorizationProvider = {
      authorize: () => decision,
    };

    await expectForbidden(() => requireAuthorization(provider, REQUEST));
  });

  it('denies an own getter for allowed without invoking it', async () => {
    const getter = vi.fn(() => true);
    const decision = {};
    Object.defineProperty(decision, 'allowed', {
      get: getter,
      enumerable: true,
    });
    const provider: AuthorizationProvider = {
      authorize: () => decision as { allowed: boolean },
    };

    await expectForbidden(() => requireAuthorization(provider, REQUEST));
    expect(getter).not.toHaveBeenCalled();
  });

  it('denies a throwing getter for allowed with deterministic 403', async () => {
    const decision = {};
    Object.defineProperty(decision, 'allowed', {
      get() {
        throw new Error('decision getter failed');
      },
      enumerable: true,
    });
    const provider: AuthorizationProvider = {
      authorize: () => decision as { allowed: boolean },
    };

    await expectForbidden(() => requireAuthorization(provider, REQUEST));
  });

  it('denies a proxy decision whose getOwnPropertyDescriptor trap throws', async () => {
    const decision = new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          throw new Error('descriptor trap failed');
        },
      },
    );
    const provider: AuthorizationProvider = {
      authorize: () => decision as { allowed: boolean },
    };

    await expectForbidden(() => requireAuthorization(provider, REQUEST));
  });

  it('accepts an own data property on a proxy decision', async () => {
    const decision = new Proxy(
      { allowed: true },
      {
        getOwnPropertyDescriptor(target, property) {
          return Reflect.getOwnPropertyDescriptor(target, property);
        },
      },
    );
    const provider: AuthorizationProvider = {
      authorize: () => decision as { allowed: boolean },
    };

    await expect(requireAuthorization(provider, REQUEST)).resolves.toBeUndefined();
  });
});
