import { createHash, createHmac, randomUUID } from 'node:crypto';

import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';

import { CLOCK, type Clock } from '../common/clock.js';
import { RateLimitedException } from '../common/rate-limit.exception.js';
import { canonicalUuid } from '../common/uuid.js';
import { getConfig, type AppConfig } from '../config/env.js';
import { AuditService } from '../audit/audit.service.js';
import { AuditActorType } from '../generated/prisma/enums.js';
import { CredentialIssuanceService } from './credential-issuance.service.js';
import { OtpRepository } from './otp.repository.js';
import {
  generateOtpCode,
  hashOtp,
  hashVerificationGrant,
  generateVerificationGrant,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  VERIFICATION_GRANT_TTL_MS,
  verifyOtpHash,
} from './otp-crypto.js';
import { normalizePhone } from './phone-normalization.js';
import type { OtpDeliveryProvider } from './otp-delivery.js';
import { OTP_RATE_LIMITER, type OtpRateLimiter } from './otp-rate-limiter.js';

@Injectable()
export class OtpAuthService {
  constructor(
    @Inject(OtpRepository) private readonly repository: OtpRepository,
    @Inject(CredentialIssuanceService)
    private readonly credentials: CredentialIssuanceService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject('OTP_DELIVERY_PROVIDER')
    private readonly delivery: OtpDeliveryProvider,
    @Inject(OTP_RATE_LIMITER) private readonly rateLimiter: OtpRateLimiter,
  ) {}

  private now(): Date {
    const value = this.clock();
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
      throw new Error('Invalid clock value.');
    }
    return value;
  }

  private getConfig(): AppConfig {
    return getConfig();
  }

  private otpSecret(): { secret: string; keyVersion: number } {
    const config = this.getConfig();
    const secret = config.otp.secrets[config.otp.keyVersion];
    if (typeof secret !== 'string' || secret.trim() === '') {
      throw new HttpException({ code: 'OTP_NOT_CONFIGURED' }, HttpStatus.SERVICE_UNAVAILABLE);
    }
    return { secret, keyVersion: config.otp.keyVersion };
  }

  private getOtpSecret(keyVersion: number): string {
    const secret = this.getConfig().otp.secrets[keyVersion];
    if (typeof secret !== 'string' || secret.trim() === '') {
      throw new UnauthorizedException({ code: 'AUTH_INVALID_OTP' });
    }
    return secret;
  }

  async requestOtp(input: { phone: unknown; ip?: string; userAgent?: string }): Promise<{ expiresIn: number }> {
    const phone = normalizePhone(input.phone);
    if (phone === null) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR' });
    }

    let rateLimit;
    try {
      rateLimit = await this.rateLimiter.checkAndRecord({
        phone,
        ...(input.ip === undefined ? {} : { ip: input.ip }),
      });
    } catch {
      rateLimit = { accepted: false as const, reason: 'backend_unavailable' as const };
    }
    if (!rateLimit.accepted) {
      if (rateLimit.reason === 'phone_limit' || rateLimit.reason === 'ip_limit') {
        throw new RateLimitedException(rateLimit.retryAfterSeconds);
      }
      if (rateLimit.reason === 'invalid_identity') {
        throw new HttpException(
          { code: 'OTP_CLIENT_IDENTITY_UNAVAILABLE' },
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw new HttpException(
        { code: 'OTP_RATE_LIMIT_BACKEND_UNAVAILABLE' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const now = this.now();
    const { secret, keyVersion } = this.otpSecret();

    const code = generateOtpCode();
    const expiresAt = new Date(now.getTime() + OTP_TTL_MS);
    const otpId = randomUUID();
    const codeHash = hashOtp(secret, keyVersion, phone, 'login', code);

    // Resend cooldown and OTP creation share a transaction and a per-phone
    // advisory lock so concurrent requests cannot bypass the cooldown.
    await this.repository.transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${phone}), hashtext('otp:login'))`;
      const latest = await this.repository.findLatestOtp(tx, phone, 'login');
      if (latest !== null && now.getTime() - latest.createdAt.getTime() < OTP_RESEND_COOLDOWN_MS) {
        throw new HttpException({ code: 'RATE_LIMITED' }, HttpStatus.TOO_MANY_REQUESTS);
      }
      await this.repository.supersedePreviousOtps(tx, phone, 'login', now);
      await this.repository.createOtp(tx, {
        id: otpId,
        phone,
        purpose: 'login',
        codeHash,
        keyVersion,
        expiresAt,
        maxAttempts: OTP_MAX_ATTEMPTS,
        ...(input.ip === undefined ? {} : { ipHash: createHash('sha256').update(input.ip).digest('hex') }),
        ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
      });
    });

    const deliveryResult = await this.delivery.send(phone, code, otpId);
    if (deliveryResult.outcome === 'rejected') {
      await this.repository.transaction(async (tx) => {
        await tx.otpCode.delete({ where: { id: otpId } });
      });
      throw new HttpException(
        { code: 'OTP_DELIVERY_REJECTED' },
        HttpStatus.BAD_GATEWAY,
      );
    }
    if (deliveryResult.outcome !== 'accepted') {
      throw new HttpException(
        { code: 'OTP_DELIVERY_OUTCOME_UNKNOWN' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    await this.repository.transaction(async (tx) => {
      await this.audit.record(tx, {
        actorType: AuditActorType.system,
        action: 'auth.otp.requested',
        entityType: 'OtpCode',
        entityId: otpId,
        after: { phoneHash: createHmac('sha256', secret).update(phone).digest('hex'), purpose: 'login' },
        ...(input.ip === undefined ? {} : { ipHash: createHash('sha256').update(input.ip).digest('hex') }),
        ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
      });
    });

    return { expiresIn: Math.floor(OTP_TTL_MS / 1000) };
  }

  async verifyOtp(input: { phone: unknown; code: unknown; ip?: string; userAgent?: string }): Promise<{ grant: string; expiresIn: number }> {
    const phone = normalizePhone(input.phone);
    if (phone === null) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR' });
    }
    if (typeof input.code !== 'string' || !/^[0-9]{6}$/.test(input.code)) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR' });
    }
    const code = input.code;
    const now = this.now();

    // Atomic attempt increment.
    const latest = await this.repository.transaction(async (tx) => {
      const row = await this.repository.findLatestActiveOtp(tx, phone, 'login');
      if (row === null || row.consumedAt !== null) {
        throw new UnauthorizedException({ code: 'AUTH_INVALID_OTP' });
      }
      if (row.expiresAt.getTime() <= now.getTime()) {
        throw new UnauthorizedException({ code: 'AUTH_OTP_EXPIRED' });
      }
      if (row.attemptCount >= row.maxAttempts) {
        throw new HttpException({ code: 'AUTH_TOO_MANY_ATTEMPTS' }, HttpStatus.TOO_MANY_REQUESTS);
      }
      const incremented = await this.repository.incrementOtpAttempt(tx, row.id, row.maxAttempts, now);
      if (incremented === 0) {
        throw new HttpException({ code: 'AUTH_TOO_MANY_ATTEMPTS' }, HttpStatus.TOO_MANY_REQUESTS);
      }
      return row;
    });

    const secret = this.getOtpSecret(latest.keyVersion);

    // Constant-time verification.
    const valid = verifyOtpHash(secret, latest.keyVersion, phone, 'login', code, latest.codeHash);
    if (!valid) {
      throw new UnauthorizedException({ code: 'AUTH_INVALID_OTP' });
    }

    // Consume OTP and issue grant.
    const grantToken = generateVerificationGrant();
    await this.repository.transaction(async (tx) => {
      const consumed = await this.repository.consumeOtp(tx, latest.id, now);
      if (consumed === 0) {
        throw new UnauthorizedException({ code: 'AUTH_INVALID_OTP' });
      }
      await this.repository.createGrant(tx, {
        id: randomUUID(),
        phone,
        purpose: 'login',
        tokenHash: grantToken.hash,
        expiresAt: new Date(now.getTime() + VERIFICATION_GRANT_TTL_MS),
        ...(input.ip === undefined ? {} : { ipHash: createHash('sha256').update(input.ip).digest('hex') }),
        ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
      });
      await this.audit.record(tx, {
        actorType: AuditActorType.system,
        action: 'auth.otp.verified',
        entityType: 'VerificationGrant',
        entityId: null,
        after: { phoneHash: createHmac('sha256', secret).update(phone).digest('hex'), purpose: 'login' },
        ...(input.ip === undefined ? {} : { ipHash: createHash('sha256').update(input.ip).digest('hex') }),
        ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
      });
    });

    return { grant: grantToken.raw, expiresIn: Math.floor(VERIFICATION_GRANT_TTL_MS / 1000) };
  }

  async complete(input: { grant: unknown; fullName?: unknown; ip?: string; userAgent?: string }): Promise<{
    accessToken: string;
    refreshToken: string;
    tokenType: 'Bearer';
    expiresIn: number;
  }> {
    if (typeof input.grant !== 'string') {
      throw new UnauthorizedException({ code: 'AUTH_INVALID_TOKEN' });
    }
    const tokenHash = hashVerificationGrant(input.grant);
    if (tokenHash === null) {
      throw new UnauthorizedException({ code: 'AUTH_INVALID_TOKEN' });
    }
    const now = this.now();

    const run = await this.repository.transaction(async (tx) => {
      const row = await this.repository.findGrantByHash(tx, tokenHash);
      if (row === null) {
        throw new UnauthorizedException({ code: 'AUTH_INVALID_TOKEN' });
      }
      if (row.consumedAt !== null) {
        throw new UnauthorizedException({ code: 'AUTH_INVALID_TOKEN' });
      }
      if (row.expiresAt.getTime() <= now.getTime()) {
        throw new UnauthorizedException({ code: 'AUTH_INVALID_TOKEN' });
      }
      const consumed = await this.repository.consumeGrant(tx, row.id, now);
      if (consumed === 0) {
        throw new UnauthorizedException({ code: 'AUTH_INVALID_TOKEN' });
      }

      const phone = row.phone;
      const user = await this.repository.findUserByPhone(tx, phone);
      if (user !== null && (user.status !== 'active' || user.deletedAt !== null)) {
        throw new UnauthorizedException({ code: 'AUTH_INVALID_TOKEN' });
      }

      let userId: string;
      if (user === null) {
        const fullName = typeof input.fullName === 'string' ? input.fullName.trim() : '';
        if (fullName.length === 0 || fullName.length > 150) {
          throw new BadRequestException({ code: 'VALIDATION_ERROR' });
        }
        userId = canonicalUuid(randomUUID())!;
        await tx.user.create({
          data: {
            id: userId,
            phone,
            fullName,
            status: 'active',
            preferredLanguage: 'uz-Latn',
            deletedAt: null,
          },
        });
      } else {
        userId = user.id;
      }

      const phoneHash = createHmac('sha256', this.otpSecret().secret).update(phone).digest('hex');
      const ipHash = input.ip === undefined ? undefined : createHash('sha256').update(input.ip).digest('hex');
      const issued = await this.credentials.issueForVerifiedIdentity(
        {
          userId,
          authMethod: 'otp',
          ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
          ...(ipHash === undefined ? {} : { ipHash }),
        },
        tx,
      );

      await this.audit.record(tx, {
        actorType: AuditActorType.user,
        actorUserId: userId,
        action: 'auth.login.completed',
        entityType: 'User',
        entityId: userId,
        after: { phoneHash, method: 'otp' },
        ...(ipHash === undefined ? {} : { ipHash }),
        ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
      });

      return issued;
    });

    return {
      accessToken: run.accessToken,
      refreshToken: run.refreshToken,
      tokenType: run.tokenType,
      expiresIn: run.expiresIn,
    };
  }
}
