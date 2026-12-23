import 'reflect-metadata';

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { Module, NotFoundException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { configureApplication } from '../app.factory.js';
import { AppModule } from '../app.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { FakeOtpDeliveryProvider, DisabledOtpDeliveryProvider } from '../auth/otp-delivery.js';
import { TestOtpController } from '../auth/test-otp.controller.js';
import { loadConfig } from '../config/env.js';
import { createAppLogger } from '../logging/logger.js';
import type { PrismaService } from '../prisma/prisma.service.js';

const ENV: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
};

const SRC_DIR = new URL('../', import.meta.url);
const API_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

function readSource(relativePath: string): string {
  return readFileSync(new URL(relativePath, SRC_DIR), 'utf8');
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

@Module({
  imports: [AuthModule.register()],
})
class ProductionAuthWiringModule {}

let normalApp: NestExpressApplication;
let productionWiringApp: NestExpressApplication;
let normalBase = '';

beforeAll(async () => {
  const config = loadConfig(ENV);
  const logger = createAppLogger({ ...config, logLevel: 'silent' } as typeof config);
  normalApp = await NestFactory.create<NestExpressApplication>(AppModule.register(), {
    logger: false,
  });
  configureApplication(normalApp, config, logger);
  await normalApp.listen(0, '127.0.0.1');
  const address = normalApp.getHttpServer().address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('expected a bound TCP address');
  }
  normalBase = `http://127.0.0.1:${address.port}`;

  productionWiringApp = await NestFactory.create<NestExpressApplication>(
    ProductionAuthWiringModule,
    { logger: false },
  );
});

afterAll(async () => {
  await normalApp.close();
  await productionWiringApp.close();
});

describe('test harness is absent from the normal application', () => {
  it('does not expose the test OTP routes through AppModule', async () => {
    const latest = await fetch(`${normalBase}/api/v1/auth/test/otp/latest?phone=%2B998900000001`);
    expect(latest.status).toBe(404);

    const clear = await fetch(`${normalBase}/api/v1/auth/test/otp?phone=%2B998900000001`, {
      method: 'DELETE',
    });
    expect(clear.status).toBe(404);
  });

  it('registers the disabled OTP provider and no fake provider or test controller in normal wiring', () => {
    const provider = productionWiringApp.get<unknown>('OTP_DELIVERY_PROVIDER');
    expect(provider).toBeInstanceOf(DisabledOtpDeliveryProvider);
    expect(provider).not.toBeInstanceOf(FakeOtpDeliveryProvider);
    expect(() => productionWiringApp.get(FakeOtpDeliveryProvider)).toThrow();
    expect(() => productionWiringApp.get(TestOtpController)).toThrow();
  });

  it('does not let environment configuration select test mode', () => {
    const appModule = stripComments(readSource('app.module.ts'));
    const authModule = stripComments(readSource('auth/auth.module.ts'));
    expect(appModule).not.toContain('process.env');
    expect(authModule).not.toContain('process.env');
    expect(appModule).toContain('options.testMode === true');
    expect(authModule).toContain('options.testMode === true');
  });

  it('enables test mode only in the dedicated E2E bootstrap', () => {
    const main = stripComments(readSource('main.ts'));
    const e2eMain = stripComments(readSource('e2e-main.ts'));
    expect(main).not.toContain('testMode');
    expect(e2eMain).toContain('testMode: true');
    const guardIndex = e2eMain.indexOf('assertDisposableE2eDatabase(config)');
    const createIndex = e2eMain.indexOf('createApplication(');
    const listenIndex = e2eMain.indexOf('app.listen(config.port, config.host)');
    expect(guardIndex).toBeGreaterThan(-1);
    expect(createIndex).toBeGreaterThan(guardIndex);
    expect(listenIndex).toBeGreaterThan(createIndex);
  });

  it('binds the E2E HTTP server only to the validated loopback host', () => {
    const e2eMain = stripComments(readSource('e2e-main.ts'));
    expect(e2eMain).toContain('app.listen(config.port, config.host)');
    expect(e2eMain).not.toMatch(/\b\d{1,3}(?:\.\d{1,3}){3}\b/);
    expect(e2eMain).not.toContain('0.0.0.0');
  });
});

describe('TestOtpController fails closed', () => {
  const originalToken = process.env.E2E_TEST_TOKEN;

  function makeController() {
    const delivery = new FakeOtpDeliveryProvider();
    delivery.sent.push(
      { phone: '+998900000001', code: '111111', idempotencyKey: 'id-1' },
      { phone: '+998900000002', code: '222222', idempotencyKey: 'id-2' },
    );
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = { otpCode: { deleteMany } } as unknown as PrismaService;
    return { delivery, deleteMany, controller: new TestOtpController(delivery, prisma) };
  }

  function setToken(value: string | undefined): void {
    if (value === undefined) {
      delete process.env.E2E_TEST_TOKEN;
    } else {
      process.env.E2E_TEST_TOKEN = value;
    }
  }

  function restoreToken(): void {
    if (originalToken === undefined) {
      delete process.env.E2E_TEST_TOKEN;
    } else {
      process.env.E2E_TEST_TOKEN = originalToken;
    }
  }

  function withToken(value: string | undefined, run: () => void): void {
    setToken(value);
    try {
      run();
    } finally {
      restoreToken();
    }
  }

  it('rejects a missing, empty or incorrect token for latest and clear', async () => {
    const { controller, deleteMany } = makeController();
    setToken('expected-test-token');
    try {
      expect(() => controller.latest('+998900000001', undefined)).toThrow(NotFoundException);
      expect(() => controller.latest('+998900000001', '')).toThrow(NotFoundException);
      expect(() => controller.latest('+998900000001', 'wrong-token')).toThrow(NotFoundException);
      expect(() => controller.latest('+998900000001', 'expected-test-tokeX')).toThrow(
        NotFoundException,
      );
      await expect(controller.clear('+998900000001', undefined)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(controller.clear('+998900000001', 'wrong-token')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    } finally {
      restoreToken();
    }
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('fails closed when E2E_TEST_TOKEN is not configured', () => {
    const { controller } = makeController();
    withToken(undefined, () => {
      expect(() => controller.latest('+998900000001', 'anything')).toThrow(NotFoundException);
      expect(() => controller.latest('+998900000001', undefined)).toThrow(NotFoundException);
    });
    withToken('', () => {
      expect(() => controller.latest('+998900000001', '')).toThrow(NotFoundException);
    });
  });

  it('returns only the latest code for the requested phone with a valid token', () => {
    const { controller } = makeController();
    withToken('expected-test-token', () => {
      expect(controller.latest('+998900000001', 'expected-test-token')).toEqual({
        data: { code: '111111' },
      });
      expect(controller.latest('+998900000002', 'expected-test-token')).toEqual({
        data: { code: '222222' },
      });
    });
  });

  it('limits OTP cleanup to the requested E2E test phone', async () => {
    const { controller, delivery, deleteMany } = makeController();
    setToken('expected-test-token');
    try {
      await controller.clear('+998900000001', 'expected-test-token');
    } finally {
      restoreToken();
    }
    expect(deleteMany).toHaveBeenCalledTimes(1);
    expect(deleteMany).toHaveBeenCalledWith({ where: { phone: '+998900000001' } });
    expect(delivery.sent.map((entry) => entry.phone)).toEqual(['+998900000002']);
  });

  it('never issues a database-wide delete when no phone is supplied', async () => {
    const { controller, delivery, deleteMany } = makeController();
    setToken('expected-test-token');
    try {
      await controller.clear(undefined, 'expected-test-token');
    } finally {
      restoreToken();
    }
    expect(deleteMany).not.toHaveBeenCalled();
    expect(delivery.sent).toHaveLength(0);
  });
});

describe('.env.e2e is ignored and untracked', () => {
  it('stays ignored by Git', () => {
    expect(() =>
      execFileSync('git', ['check-ignore', '-q', 'apps/api/.env.e2e'], { cwd: REPO_ROOT }),
    ).not.toThrow();
  });

  it('is not tracked by Git', () => {
    let tracked = true;
    try {
      execFileSync('git', ['ls-files', '--error-unmatch', 'apps/api/.env.e2e'], {
        cwd: REPO_ROOT,
        stdio: 'ignore',
      });
    } catch {
      tracked = false;
    }
    expect(tracked).toBe(false);
  });
});
