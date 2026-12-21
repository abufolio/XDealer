import 'reflect-metadata';

import { Controller, Get, Inject, Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { attachAuthContext } from '../common/auth-context.js';
import { AUTHORIZATION_PROVIDER, type AuthorizationProvider } from '../common/authorization.js';
import { loadConfig } from '../config/env.js';
import { ACCESS_TOKEN_VERIFIER, type AccessTokenVerifier } from './access-token-verifier.js';
import { AuthGuard } from './auth.guard.js';
import { AuthModule } from './auth.module.js';
import { PermissionsGuard } from './permissions.guard.js';
import { PersistedAuthorizationProvider } from './persisted-authorization.provider.js';

const ENV: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
};

@Injectable()
class ConsumerService {
  constructor(@Inject(AUTHORIZATION_PROVIDER) readonly authorization: AuthorizationProvider) {}
}

@Module({ providers: [ConsumerService], exports: [ConsumerService] })
class ConsumerModule {}

@Controller('wiring-probe')
class WiringProbeController {
  @Get()
  probe(): { ok: boolean } {
    return { ok: true };
  }
}

@Module({
  imports: [AuthModule.register(), ConsumerModule],
  controllers: [WiringProbeController],
})
class SecurityWiringModule {}

let app: INestApplication;
let base = '';

beforeAll(async () => {
  loadConfig(ENV);
  app = await NestFactory.create(SecurityWiringModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('expected a bound TCP address');
  }
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await app.close();
});

describe('AuthModule wiring', () => {
  it('registers the production AuthorizationProvider so non-importing modules can inject it', () => {
    const consumer = app.get(ConsumerService);
    expect(consumer.authorization).toBeInstanceOf(PersistedAuthorizationProvider);
  });

  it('registers the real AuthGuard globally so an unmarked route fails closed', async () => {
    const response = await fetch(`${base}/wiring-probe`);

    expect(response.status).toBe(401);
  });

  it('registers a fail-closed default token verifier until the JWT contract is approved', async () => {
    const verifier = app.get<AccessTokenVerifier>(ACCESS_TOKEN_VERIFIER);
    await expect(Promise.resolve(verifier.verify('untrusted-token'))).resolves.toBeNull();
  });

  it('runs AuthGuard before PermissionsGuard and keeps unmarked routes fail-closed', async () => {
    const order: string[] = [];
    const originalPermissions = PermissionsGuard.prototype.canActivate;
    const authSpy = vi
      .spyOn(AuthGuard.prototype, 'canActivate')
      .mockImplementation(async (context) => {
        order.push('auth');
        attachAuthContext(context.switchToHttp().getRequest(), {
          userId: '11111111-1111-4111-8111-111111111111',
          sessionId: '22222222-2222-4222-8222-222222222222',
        });
        return true;
      });
    const permissionsSpy = vi
      .spyOn(PermissionsGuard.prototype, 'canActivate')
      .mockImplementation(async function (this: PermissionsGuard, context) {
        order.push('permissions');
        return originalPermissions.call(this, context);
      });

    try {
      const response = await fetch(`${base}/wiring-probe`);

      expect(response.status).toBe(403);
      expect(order).toEqual(['auth', 'permissions']);
    } finally {
      authSpy.mockRestore();
      permissionsSpy.mockRestore();
    }
  });
});
