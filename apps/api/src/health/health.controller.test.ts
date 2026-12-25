import { afterEach, describe, expect, it, vi } from 'vitest';
import { CORE_DEPENDENCIES, OPTIONAL_DEPENDENCIES } from '@xdealer/shared';

import { PassthroughHttpException } from '../common/passthrough.exception.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { HealthController, READINESS_QUERY_TIMEOUT_MS } from './health.controller.js';

function fakePrisma(queryRaw: (...args: unknown[]) => Promise<unknown>): PrismaService {
  return { $queryRaw: vi.fn(queryRaw) } as unknown as PrismaService;
}

async function readinessFailure(controller: HealthController): Promise<PassthroughHttpException> {
  const result = await controller.readiness().catch((error: unknown) => error);
  expect(result).toBeInstanceOf(PassthroughHttpException);
  return result as PassthroughHttpException;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('HealthController', () => {
  it('keeps liveness independent of the database', () => {
    const queryRaw = vi.fn();
    const controller = new HealthController(fakePrisma(queryRaw));

    expect(controller.liveness()).toEqual({ status: 'ok', service: 'xdealer-api' });
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('declares database as the only blocking dependency and reports storage separately', async () => {
    const controller = new HealthController(fakePrisma(vi.fn().mockResolvedValue([{ ok: 1 }])));

    const response = await controller.readiness();

    expect(CORE_DEPENDENCIES).toEqual(['database']);
    expect(OPTIONAL_DEPENDENCIES).toEqual(['storage']);
    expect(Object.keys(response.dependencies).sort()).toEqual(
      [...CORE_DEPENDENCIES, ...OPTIONAL_DEPENDENCIES].sort(),
    );
    expect(response.dependencies.storage).toBe('not_configured');
  });

  it('reports ready when the database answers the ping', async () => {
    const queryRaw = vi.fn().mockResolvedValue([{ ok: 1 }]);
    const controller = new HealthController(fakePrisma(queryRaw));

    await expect(controller.readiness()).resolves.toEqual({
      status: 'ready',
      dependencies: { database: 'ok', storage: 'not_configured' },
    });
    expect(queryRaw).toHaveBeenCalledOnce();
  });

  it('throws the 503 contract body when the database query fails', async () => {
    const controller = new HealthController(
      fakePrisma(vi.fn().mockRejectedValue(new Error('database unavailable'))),
    );

    const error = await readinessFailure(controller);

    expect(error.getStatus()).toBe(503);
    expect(error.getResponse()).toEqual({
      status: 'not_ready',
      dependencies: { database: 'unavailable', storage: 'not_configured' },
    });
  });

  it('returns the same 503 contract when the ping times out', async () => {
    vi.useFakeTimers();
    const pending = new Promise<never>(() => {});
    const controller = new HealthController(fakePrisma(vi.fn(() => pending)));

    const result = controller.readiness().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(READINESS_QUERY_TIMEOUT_MS);
    const error = await result;

    expect(error).toBeInstanceOf(PassthroughHttpException);
    expect((error as PassthroughHttpException).getStatus()).toBe(503);
    expect((error as PassthroughHttpException).getResponse()).toEqual({
      status: 'not_ready',
      dependencies: { database: 'unavailable', storage: 'not_configured' },
    });
  });
});
