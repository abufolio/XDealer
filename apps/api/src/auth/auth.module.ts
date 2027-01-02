import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { AUTHORIZATION_PROVIDER } from '../common/authorization.js';
import { CLOCK, systemClock, type Clock } from '../common/clock.js';
import { CompaniesModule } from '../companies/companies.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { getConfig } from '../config/env.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ACCESS_TOKEN_KEYRING,
  loadAccessTokenKeyring,
  type AccessTokenKeyring,
} from './access-token-keyring.js';
import { AccessTokenSigner } from './access-token.signer.js';
import {
  ACCESS_TOKEN_VERIFIER,
  type AccessTokenVerifier,
} from './access-token-verifier.js';
import { AuthController } from './auth.controller.js';
import { AuthProfileService } from './auth-profile.service.js';
import { AuthGuard } from './auth.guard.js';
import { AuthRepository } from './auth.repository.js';
import { CredentialIssuanceService } from './credential-issuance.service.js';
import type { OtpDeliveryProvider } from './otp-delivery.js';
import { DisabledOtpDeliveryProvider, FakeOtpDeliveryProvider } from './otp-delivery.js';
import { DevSmsOtpDeliveryProvider } from './devsms-otp-delivery.provider.js';
import { TestOtpController } from './test-otp.controller.js';
import { OtpCleanupService } from './otp-cleanup.service.js';
import { OtpRepository } from './otp.repository.js';
import { TelegramAuthChallengeRepository } from './telegram-auth-challenge.repository.js';
import { TelegramAuthService } from './telegram-auth.service.js';
import { AuditService } from '../audit/audit.service.js';
import { createTelegramChallengeRateLimiter, TELEGRAM_CHALLENGE_RATE_LIMITER } from './telegram-challenge-rate-limiter.js';
import { OTP_RATE_LIMITER, createOtpRateLimiter, type OtpRateLimiter } from './otp-rate-limiter.js';
import { OtpAuthService } from './otp.service.js';
import { Ed25519AccessTokenVerifier } from './ed25519-access-token-verifier.js';
import { PermissionsGuard } from './permissions.guard.js';
import { PersistedAuthorizationProvider } from './persisted-authorization.provider.js';
import { RefreshTokenRepository } from './refresh-token.repository.js';
import { SessionRepository } from './session.repository.js';
import { SessionService } from './session.service.js';

export interface AuthModuleOptions {
  /**
   * Trusted Ed25519 keyring for the production verifier and signer. When
   * omitted, the keyring is loaded from validated configuration. Production
   * startup fails closed if the configuration or keys are missing or invalid.
   */
  readonly accessTokenKeyring?: AccessTokenKeyring;
  /** Optional test override. The default is the production verifier. */
  readonly accessTokenVerifier?: AccessTokenVerifier;
  readonly clock?: Clock;
  /** Strictly test-only mode. Never enable in production. */
  readonly testMode?: boolean;
}

/**
 * Security foundation module.
 *
 * Registers the global authentication guard, the global permission guard, the
 * production AuthorizationProvider and the production Ed25519 access-token
 * verifier/signer. The module is global so future trusted auth flows can use
 * the internal credential issuance service without a module cycle.
 *
 * Guard order is intentional: AuthGuard runs first and attaches the trusted
 * principal; PermissionsGuard runs second and enforces route metadata.
 * Token issuance is internal only; the single HTTP credential route is
 * `POST /auth/refresh`, which requires a valid opaque refresh token.
 */
@Module({})
export class AuthModule {
  static register(options: AuthModuleOptions = {}): DynamicModule {
    const clock = options.clock ?? systemClock;
    const testMode = options.testMode === true;
    const fakeOtp = testMode ? new FakeOtpDeliveryProvider() : undefined;
    return {
      global: true,
      module: AuthModule,
      imports: [PrismaModule, CompaniesModule, AuditModule],
      controllers: testMode ? [AuthController, TestOtpController] : [AuthController],
      providers: [
        { provide: CLOCK, useValue: clock },
        {
          provide: ACCESS_TOKEN_KEYRING,
          useFactory: async (): Promise<AccessTokenKeyring> => {
            if (options.accessTokenKeyring !== undefined) {
              return options.accessTokenKeyring;
            }
            const config = getConfig();
            return loadAccessTokenKeyring(config.accessToken, config.isProduction);
          },
        },
        {
          provide: Ed25519AccessTokenVerifier,
          inject: [ACCESS_TOKEN_KEYRING, CLOCK],
          useFactory: (
            keyring: AccessTokenKeyring,
            configuredClock: Clock,
          ): Ed25519AccessTokenVerifier =>
            new Ed25519AccessTokenVerifier(keyring, configuredClock),
        },
        {
          provide: ACCESS_TOKEN_VERIFIER,
          inject: [Ed25519AccessTokenVerifier],
          useFactory: (
            productionVerifier: Ed25519AccessTokenVerifier,
          ): AccessTokenVerifier => options.accessTokenVerifier ?? productionVerifier,
        },
        AuthRepository,
        RefreshTokenRepository,
        SessionRepository,
        OtpRepository,
        TelegramAuthChallengeRepository,
        {
          provide: TELEGRAM_CHALLENGE_RATE_LIMITER,
          inject: [PrismaService],
          useFactory: (prisma: PrismaService): unknown =>
            createTelegramChallengeRateLimiter(getConfig(), prisma),
        },
        {
          provide: TelegramAuthService,
          inject: [TelegramAuthChallengeRepository, CredentialIssuanceService, AuditService, CLOCK, TELEGRAM_CHALLENGE_RATE_LIMITER],
          useFactory: (
            repository: TelegramAuthChallengeRepository,
            credentials: CredentialIssuanceService,
            audit: AuditService,
            clock: Clock,
            rateLimiter: unknown,
          ): TelegramAuthService =>
            new TelegramAuthService(
              repository,
              credentials,
              audit,
              clock,
              rateLimiter as never,
            ),
        },
        {
          provide: OTP_RATE_LIMITER,
          inject: [PrismaService],
          useFactory: (prisma: PrismaService): OtpRateLimiter =>
            createOtpRateLimiter(getConfig(), prisma),
        },
        OtpAuthService,
        OtpCleanupService,
        {
          provide: 'OTP_DELIVERY_PROVIDER',
          useFactory: (): OtpDeliveryProvider => {
            if (testMode && fakeOtp !== undefined) {
              return fakeOtp;
            }
            const config = getConfig();
            if (config.otpDelivery.provider === 'devsms') {
              return new DevSmsOtpDeliveryProvider({
                apiToken: config.otpDelivery.devsms.apiToken!,
                serviceName: config.otpDelivery.devsms.serviceName!,
              });
            }
            if (config.otpDelivery.provider === 'fake') {
              return new FakeOtpDeliveryProvider();
            }
            return new DisabledOtpDeliveryProvider();
          },
        },
        ...(testMode && fakeOtp !== undefined
          ? [{ provide: FakeOtpDeliveryProvider, useValue: fakeOtp }]
          : []),
        SessionService,
        AuthProfileService,
        AccessTokenSigner,
        CredentialIssuanceService,
        PersistedAuthorizationProvider,
        { provide: AUTHORIZATION_PROVIDER, useExisting: PersistedAuthorizationProvider },
        AuthGuard,
        { provide: APP_GUARD, useExisting: AuthGuard },
        PermissionsGuard,
        { provide: APP_GUARD, useExisting: PermissionsGuard },
      ],
      exports: [
        AUTHORIZATION_PROVIDER,
        ACCESS_TOKEN_VERIFIER,
        AuthGuard,
        PermissionsGuard,
        CredentialIssuanceService,
        OtpAuthService,
        OtpCleanupService,
        TelegramAuthService,
      ],
    };
  }
}
