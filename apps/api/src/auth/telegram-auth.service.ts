import { createHash, randomUUID } from 'node:crypto';

import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { CLOCK, type Clock } from '../common/clock.js';
import { canonicalUuid } from '../common/uuid.js';
import { getConfig } from '../config/env.js';
import { AuditService } from '../audit/audit.service.js';
import { AuditActorType } from '../generated/prisma/enums.js';
import { CredentialIssuanceService } from './credential-issuance.service.js';
import { normalizePhone } from './phone-normalization.js';
import { TelegramAuthChallengeRepository } from './telegram-auth-challenge.repository.js';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

@Injectable()
export class TelegramAuthService {
  constructor(
    @Inject(TelegramAuthChallengeRepository)
    private readonly repository: TelegramAuthChallengeRepository,
    @Inject(CredentialIssuanceService)
    private readonly credentials: CredentialIssuanceService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private now(): Date {
    const value = this.clock();
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
      throw new Error('Invalid clock value.');
    }
    return value;
  }

  private botUsername(): string {
    const configured = process.env.TELEGRAM_BOT_USERNAME;
    if (typeof configured === 'string' && configured.trim() !== '') {
      return configured.trim();
    }
    return 'X_DealerBot';
  }

  async createChallenge(input: {
    phone: unknown;
    bindingHash: string;
    ip?: string;
    userAgent?: string;
  }): Promise<{ challengeId: string; expiresIn: number; botDeepLink: string }> {
    const phone = normalizePhone(input.phone);
    if (phone === null) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR' });
    }
    if (typeof input.bindingHash !== 'string' || input.bindingHash.length !== 64) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR' });
    }

    const now = this.now();
    const id = canonicalUuid(randomUUID())!;
    const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS);

    await this.repository.transaction(async (tx) => {
      await this.repository.create(tx, {
        id,
        phone,
        browserBindingHash: input.bindingHash,
        status: 'pending',
        expiresAt,
        ...(input.ip === undefined
          ? {}
          : { ipHash: createHash('sha256').update(input.ip).digest('hex') }),
        ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
      });
      await this.audit.record(tx, {
        actorType: AuditActorType.system,
        action: 'auth.telegram.challenge.created',
        entityType: 'TelegramAuthChallenge',
        entityId: id,
        after: { phoneHash: createHash('sha256').update(phone).digest('hex') },
        ...(input.ip === undefined
          ? {}
          : { ipHash: createHash('sha256').update(input.ip).digest('hex') }),
        ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
      });
    });

    const botDeepLink = `https://t.me/${this.botUsername()}?start=auth_${id}`;
    return { challengeId: id, expiresIn: Math.floor(CHALLENGE_TTL_MS / 1000), botDeepLink };
  }

  async getStatus(
    id: string,
    bindingHash: string,
  ): Promise<{ status: string; expiresIn: number }> {
    const canonical = canonicalUuid(id);
    if (canonical === null || canonical !== id) {
      throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
    }
    if (typeof bindingHash !== 'string' || bindingHash.length !== 64) {
      throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
    }

    const now = this.now();
    const row = await this.repository.transaction(async (tx) => {
      await this.repository.expireStale(tx, now);
      return this.repository.findById(tx, id);
    });

    if (row === null) {
      throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
    }
    if (row.browserBindingHash !== bindingHash) {
      throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
    }

    const expiresIn = Math.max(0, Math.floor((row.expiresAt.getTime() - now.getTime()) / 1000));
    return { status: row.status, expiresIn };
  }

  async attachTelegramIdentity(input: {
    challengeId: string;
    telegramUserId: bigint;
    telegramChatId: bigint;
  }): Promise<void> {
    const id = canonicalUuid(input.challengeId);
    if (id === null || id !== input.challengeId) {
      throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
    }
    const now = this.now();
    await this.repository.transaction(async (tx) => {
      await this.repository.supersedePendingForTelegram(tx, input.telegramUserId, id, now);
      const updated = await this.repository.attachTelegramIdentity(tx, id, input.telegramUserId, input.telegramChatId, now);
      if (updated === 0) {
        throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
      }
    });
  }

  async findPendingChallenge(telegramUserId: bigint, telegramChatId: bigint): Promise<string | null> {
    return this.repository.transaction(async (tx) =>
      this.repository.findPendingByTelegram(tx, telegramUserId, telegramChatId),
    );
  }

  async recordContact(input: {
    challengeId: string;
    telegramUserId: bigint;
    telegramChatId: bigint;
    phoneHash: string;
  }): Promise<void> {
    const id = canonicalUuid(input.challengeId);
    if (id === null || id !== input.challengeId) {
      throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
    }
    if (typeof input.phoneHash !== 'string' || !/^[0-9a-f]{64}$/.test(input.phoneHash)) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR' });
    }

    const now = this.now();
    await this.repository.transaction(async (tx) => {
      const row = await this.repository.findById(tx, id);
      if (row === null) {
        throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
      }
      if (row.expiresAt.getTime() <= now.getTime()) {
        await this.repository.expireStale(tx, now);
        throw new UnauthorizedException({ code: 'AUTH_CHALLENGE_EXPIRED' });
      }
      if (row.telegramUserId === null || row.telegramChatId === null) {
        await this.repository.markFailed(tx, id, now);
        throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
      }
      if (row.telegramUserId !== input.telegramUserId) {
        await this.repository.markFailed(tx, id, now);
        throw new UnauthorizedException({ code: 'AUTH_TELEGRAM_CONFLICT' });
      }
      if (row.telegramChatId !== null && row.telegramChatId !== input.telegramChatId) {
        await this.repository.markFailed(tx, id, now);
        throw new UnauthorizedException({ code: 'AUTH_TELEGRAM_CONFLICT' });
      }
      const existingUser = await tx.user.findFirst({
        where: { telegramId: input.telegramUserId, deletedAt: null },
        select: { id: true, phone: true },
      });
      if (existingUser !== null && existingUser.phone !== row.phone) {
        await this.repository.markFailed(tx, id, now);
        throw new UnauthorizedException({ code: 'AUTH_TELEGRAM_CONFLICT' });
      }
      const expectedHash = createHash('sha256').update(row.phone).digest('hex');
      if (expectedHash !== input.phoneHash) {
        await this.repository.markFailed(tx, id, now);
        throw new UnauthorizedException({ code: 'AUTH_CHALLENGE_FAILED' });
      }
      if (row.status === 'pending') {
        const updated = await this.repository.markContactReceived(tx, id, input.telegramUserId, input.telegramChatId, now);
        if (updated === 0) {
          throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
        }
      }
      const verified = await this.repository.markVerified(tx, id, now);
      if (verified === 0 && row.status !== 'verified') {
        // If already verified, keep success.
        const latest = await this.repository.findById(tx, id);
        if (latest === null || latest.status !== 'verified') {
          throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
        }
      }
    });
  }

  async complete(input: {
    challengeId: string;
    bindingHash: string;
    fullName?: unknown;
    ip?: string;
    userAgent?: string;
  }): Promise<{ accessToken: string; refreshToken: string; tokenType: 'Bearer'; expiresIn: number }> {
    const id = canonicalUuid(input.challengeId);
    if (id === null || id !== input.challengeId) {
      throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
    }
    if (typeof input.bindingHash !== 'string' || input.bindingHash.length !== 64) {
      throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
    }

    const now = this.now();
    const run = await this.repository.transaction(async (tx) => {
      await this.repository.expireStale(tx, now);
      const row = await this.repository.findById(tx, id);
      if (row === null) {
        throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
      }
      if (row.browserBindingHash !== input.bindingHash) {
        throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
      }
      if (row.status !== 'verified') {
        throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
      }
      if (row.expiresAt.getTime() <= now.getTime()) {
        throw new UnauthorizedException({ code: 'AUTH_CHALLENGE_EXPIRED' });
      }
      const consumed = await this.repository.consume(tx, id, now);
      if (consumed === 0) {
        throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
      }

      const phone = row.phone;
      const user = await tx.user.findFirst({
        where: { phone },
        select: { id: true, status: true, deletedAt: true, fullName: true },
        orderBy: { createdAt: 'asc' },
      });

      if (user !== null && (user.status !== 'active' || user.deletedAt !== null)) {
        throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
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

      if (row.telegramUserId !== null) {
        const existing = await tx.user.findFirst({
          where: { telegramId: row.telegramUserId },
          select: { id: true },
        });
        if (existing !== null && existing.id !== userId) {
          throw new UnauthorizedException({ code: 'AUTH_TELEGRAM_CONFLICT' });
        }
        await tx.user.update({
          where: { id: userId },
          data: { telegramId: row.telegramUserId, lastLoginAt: now },
        });
      }

      const ipHash = input.ip === undefined ? undefined : createHash('sha256').update(input.ip).digest('hex');
      const issued = await this.credentials.issueForVerifiedIdentity(
        {
          userId,
          authMethod: 'telegram',
          ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
          ...(ipHash === undefined ? {} : { ipHash }),
        },
        tx,
      );

      await this.audit.record(tx, {
        actorType: AuditActorType.user,
        actorUserId: userId,
        action: 'auth.telegram.completed',
        entityType: 'User',
        entityId: userId,
        after: { phoneHash: createHash('sha256').update(phone).digest('hex'), method: 'telegram' },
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