import 'reflect-metadata';

import { Writable } from 'node:stream';

import { Pool } from 'pg';
import type { DestinationStream } from 'pino';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApplication } from './app.factory.js';
import { loadConfig } from './config/env.js';
import { createAppLogger } from './logging/logger.js';
import { PrismaService } from './prisma/prisma.service.js';

const ENV: Record<string, string> = {
  NODE_ENV: 'test',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
  LOG_LEVEL: 'silent',
};

function memoryStream(): DestinationStream {
  return new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  }) as unknown as DestinationStream;
}

type QueryRaw = (...args: unknown[]) => Promise<unknown>;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('graceful shutdown', () => {
  it('drains an in-flight request before closing database connections and unregisters hooks', async () => {
    const config = loadConfig(ENV);

    let releaseQuery: () => void = () => {};
    let markQueryStarted: () => void = () => {};
    const queryStarted = new Promise<void>((resolve) => {
      markQueryStarted = resolve;
    });
    const queryGate = new Promise<unknown[]>((resolve) => {
      releaseQuery = () => resolve([{ ok: 1 }]);
    });

    const queryRaw = vi.spyOn(
      PrismaService.prototype as unknown as { $queryRaw: QueryRaw },
      '$queryRaw',
    );
    queryRaw.mockImplementation(() => {
      markQueryStarted();
      return queryGate;
    });

    const events: string[] = [];
    const disconnect = vi
      .spyOn(
        PrismaService.prototype as unknown as { $disconnect: () => Promise<void> },
        '$disconnect',
      )
      .mockImplementation(async () => {
        events.push('prisma-disconnect');
      });
    const poolEnd = vi
      .spyOn(Pool.prototype as unknown as { end: () => Promise<void> }, 'end')
      .mockImplementation(async () => {
        events.push('pool-end');
      });

    const sigtermBefore = process.listenerCount('SIGTERM');
    const sigintBefore = process.listenerCount('SIGINT');

    const app = await createApplication(config, createAppLogger(config, memoryStream()));
    await app.listen(0, '127.0.0.1');
    let closed = false;

    try {
      expect(process.listenerCount('SIGTERM')).toBe(sigtermBefore + 1);
      expect(process.listenerCount('SIGINT')).toBe(sigintBefore + 1);

      const address = app.getHttpServer().address();
      if (typeof address !== 'object' || address === null) {
        throw new Error('expected a bound TCP address');
      }
      const base = `http://127.0.0.1:${address.port}`;

      const responsePromise = fetch(`${base}/health/ready`).then(async (response) => {
        const body = (await response.json()) as unknown;
        events.push('response-finished');
        return { status: response.status, body };
      });

      await queryStarted;
      events.push('close-started');
      const closePromise = app.close();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(events).not.toContain('response-finished');

      releaseQuery();
      const response = await responsePromise;
      await closePromise;
      closed = true;

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        status: 'ready',
        dependencies: { database: 'ok', storage: 'not_configured' },
      });
      expect(events).toEqual([
        'close-started',
        'response-finished',
        'prisma-disconnect',
        'pool-end',
      ]);
      expect(disconnect).toHaveBeenCalledOnce();
      expect(poolEnd).toHaveBeenCalledOnce();
    } finally {
      if (!closed) {
        await app.close().catch(() => undefined);
      }
    }

    expect(process.listenerCount('SIGTERM')).toBe(sigtermBefore);
    expect(process.listenerCount('SIGINT')).toBe(sigintBefore);
  });
});
