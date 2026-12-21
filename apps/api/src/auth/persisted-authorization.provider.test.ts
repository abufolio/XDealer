import { describe, expect, it, vi } from 'vitest';

import type { AuthorizationRequest } from '../common/authorization.js';
import type { AuthorizationResolutionService } from '../companies/authorization-resolution.service.js';
import { PersistedAuthorizationProvider } from './persisted-authorization.provider.js';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const COMPANY = '33333333-3333-4333-8333-333333333333';
const NOW = new Date('2026-12-21T12:00:00.000Z');

const REQUEST: AuthorizationRequest = {
  actorUserId: ACTOR,
  permission: 'dealer:staff_manage',
  companyId: COMPANY,
};

function makeHarness(options: {
  codes?: readonly string[] | null;
  reject?: Error;
  now?: unknown;
} = {}) {
  const resolvePermissionCodes = vi.fn(async () => {
    if (options.reject !== undefined) {
      throw options.reject;
    }
    return 'codes' in options ? options.codes : ['dealer:staff_manage'];
  });
  const resolution = {
    resolvePermissionCodes,
  } as unknown as AuthorizationResolutionService;
  const provider = new PersistedAuthorizationProvider(
    resolution,
    () => (options.now === undefined ? NOW : options.now) as Date,
  );
  return { provider, resolvePermissionCodes };
}

function decisionShape(decision: unknown): void {
  expect(typeof decision).toBe('object');
  expect(decision).not.toBeNull();
  expect(Object.getOwnPropertyDescriptor(decision, 'allowed')).toMatchObject({
    value: true,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

describe('PersistedAuthorizationProvider', () => {
  it('allows an exact permission resolved for the actor and scope', async () => {
    const { provider, resolvePermissionCodes } = makeHarness();

    const decision = await provider.authorize(REQUEST);

    expect(decision).toEqual({ allowed: true });
    decisionShape(decision);
    expect(resolvePermissionCodes).toHaveBeenCalledWith(ACTOR, COMPANY, NOW);
  });

  it('resolves platform scope with companyId null', async () => {
    const { provider, resolvePermissionCodes } = makeHarness({ codes: ['role:manage'] });

    const decision = await provider.authorize({
      actorUserId: ACTOR,
      permission: 'role:manage',
      companyId: null,
    });

    expect(decision).toEqual({ allowed: true });
    expect(resolvePermissionCodes).toHaveBeenCalledWith(ACTOR, null, NOW);
  });

  it('canonicalizes mixed-case actor and company UUIDs', async () => {
    const { provider, resolvePermissionCodes } = makeHarness();

    const decision = await provider.authorize({
      actorUserId: ACTOR.toUpperCase(),
      permission: 'dealer:staff_manage',
      companyId: COMPANY.toUpperCase(),
    });

    expect(decision).toEqual({ allowed: true });
    expect(resolvePermissionCodes).toHaveBeenCalledWith(ACTOR, COMPANY, NOW);
  });

  it('never treats an absent permission as granted (deny by default, no wildcard)', async () => {
    const { provider } = makeHarness({ codes: ['dealer:staff_manage'] });

    await expect(
      provider.authorize({ ...REQUEST, permission: 'dealer:update' }),
    ).resolves.toEqual({ allowed: false });
    await expect(
      provider.authorize({ ...REQUEST, permission: 'settings:manage' }),
    ).resolves.toEqual({ allowed: false });
  });

  it.each([
    ['empty codes', []],
    ['null resolver result', null],
    ['undefined resolver result', undefined],
    ['string resolver result', 'dealer:staff_manage'],
    ['object resolver result', { 0: 'dealer:staff_manage' }],
    ['malformed code entry', ['dealer:staff_manage', 42]],
    ['empty code entry', ['']],
    ['invalid code entry', ['DEALER:STAFF_MANAGE']],
  ])('denies malformed resolution data: %s', async (_name, codes) => {
    const { provider } = makeHarness({ codes: codes as never });
    await expect(provider.authorize(REQUEST)).resolves.toEqual({ allowed: false });
  });

  it('denies when the resolver throws or rejects', async () => {
    const { provider } = makeHarness({ reject: new Error('resolver failed') });
    await expect(provider.authorize(REQUEST)).resolves.toEqual({ allowed: false });
  });

  it.each([
    ['null request', null],
    ['undefined request', undefined],
    ['primitive request', 'request'],
    ['array request', []],
  ])('denies malformed request: %s', async (_name, request) => {
    const { provider, resolvePermissionCodes } = makeHarness();
    await expect(provider.authorize(request as never)).resolves.toEqual({ allowed: false });
    expect(resolvePermissionCodes).not.toHaveBeenCalled();
  });

  it.each([
    ['malformed actor', { ...REQUEST, actorUserId: 'user-1' }],
    ['missing actor', { permission: REQUEST.permission, companyId: COMPANY }],
    ['malformed permission', { ...REQUEST, permission: 'staff manage' }],
    ['uppercase permission', { ...REQUEST, permission: 'DEALER:STAFF_MANAGE' }],
    ['empty permission', { ...REQUEST, permission: '' }],
    ['long permission', { ...REQUEST, permission: `dealer:${'a'.repeat(80)}` }],
    ['missing permission', { actorUserId: ACTOR, companyId: COMPANY }],
    ['malformed company', { ...REQUEST, companyId: 'company-1' }],
    ['undefined company', { actorUserId: ACTOR, permission: REQUEST.permission }],
  ])('denies malformed request fields: %s', async (_name, request) => {
    const { provider, resolvePermissionCodes } = makeHarness();
    await expect(provider.authorize(request as never)).resolves.toEqual({ allowed: false });
    expect(resolvePermissionCodes).not.toHaveBeenCalled();
  });

  it('denies an invalid injected clock without resolving permissions', async () => {
    const { provider, resolvePermissionCodes } = makeHarness({ now: new Date('invalid') });
    await expect(provider.authorize(REQUEST)).resolves.toEqual({ allowed: false });
    expect(resolvePermissionCodes).not.toHaveBeenCalled();
  });

  it('denies accessor-backed request properties without invoking getters', async () => {
    const getter = vi.fn(() => ACTOR);
    const request: Record<string, unknown> = { ...REQUEST };
    Object.defineProperty(request, 'actorUserId', { get: getter, enumerable: true });
    const { provider, resolvePermissionCodes } = makeHarness();

    await expect(provider.authorize(request as never)).resolves.toEqual({ allowed: false });
    expect(getter).not.toHaveBeenCalled();
    expect(resolvePermissionCodes).not.toHaveBeenCalled();
  });
});
