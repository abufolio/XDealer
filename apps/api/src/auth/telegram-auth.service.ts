import { createHash, randomUUID } from 'node:crypto';

import { BadRequestException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { RateLimitedException } from '../common/rate-limit.exception.js';

import { CLOCK, type Clock } from '../common/clock.js';
import { canonicalUuid } from '../common/uuid.js';

import { AuditService } from '../audit/audit.service.js';
import { AuditActorType } from '../generated/prisma/enums.js';
import { CredentialIssuanceService } from './credential-issuance.service.js';
import { normalizePhone } from './phone-normalization.js';
import { TelegramAuthChallengeRepository } from './telegram-auth-challenge.repository.js';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const CHALLENGE_RATE_LIMIT = 5;
const CHALLENGE_RATE_WINDOW_MS = 60_000;

@Injectable()
export class TelegramAuthService {
  private readonly challengeBuckets = new Map<string, number[]>();

  constructor(
    @Inject(TelegramAuthChallengeRepository)
    private readonly repository: TelegramAuthChallengeRepository,
    @Inject(CredentialIssuanceService)
    private readonly credentials: CredentialIssuanceService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private consumeChallengeRateLimit(phone: string): void {
    const key = createHash('sha256').update(phone).digest('hex');
    const now = this.now().getTime();
    const cutoff = now - CHALLENGE_RATE_WINDOW_MS;
    const current = (this.challengeBuckets.get(key) ?? []).filter(
      (timestamp) => timestamp > cutoff,
    );
    if (current.length >= CHALLENGE_RATE_LIMIT) {
      this.challengeBuckets.set(key, current);
      const oldest = current[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + CHALLENGE_RATE_WINDOW_MS - now) / 1000),
      );
      throw new RateLimitedException(retryAfterSeconds);
    }
    current.push(now);
    this.challengeBuckets.set(key, current);
  }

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

    this.consumeChallengeRateLimit(phone);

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
      const updated = await this.repository.attachTelegramIdentity(tx, id, input.telegramUserId, input.telegramChatId, now);
      if (updated === 0) {
        throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
      }
      await this.repository.supersedePendingForTelegram(tx, input.telegramUserId, id, now);
    });
  }

  async findPendingChallenge(telegramUserId: bigint, telegramChatId: bigint): Promise<string | null> {
    const now = this.now();
    return this.repository.transaction(async (tx) =>
      this.repository.findPendingByTelegram(tx, telegramUserId, telegramChatId, now),
    );
  }

  async recordContact(input: {
    challengeId?: string;
    telegramUserId: bigint;
    telegramChatId: bigint;
    phoneHash: string;
  }): Promise<void> {
    if (typeof input.phoneHash !== 'string' || !/^[0-9a-f]{64}$/.test(input.phoneHash)) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR' });
    }

    const now = this.now();
    const outcome = await this.repository.transaction(async (tx) => {
      let id: string | null = null;
      if (input.challengeId !== undefined) {
        id = canonicalUuid(input.challengeId);
        if (id === null || id !== input.challengeId) {
          return 'invalid' as const;
        }
      } else {
        id = await this.repository.findPendingByTelegram(tx, input.telegramUserId, input.telegramChatId, now);
        if (id === null) {
          return 'invalid' as const;
        }
      }
      const row = await this.repository.findById(tx, id);
      if (row === null) {
        return 'invalid' as const;
      }
      if (row.expiresAt.getTime() <= now.getTime()) {
        await this.repository.expireStale(tx, now);
        await this.audit.record(tx, {
          actorType: AuditActorType.system,
          action: 'auth.telegram.contact.expired',
          entityType: 'TelegramAuthChallenge',
          entityId: id,
          after: { status: 'expired' },
        });
        return 'expired' as const;
      }
      if (row.telegramUserId === null || row.telegramChatId === null) {
        await this.repository.markFailed(tx, id, now);
        await this.audit.record(tx, {
          actorType: AuditActorType.system,
          action: 'auth.telegram.contact.failed',
          entityType: 'TelegramAuthChallenge',
          entityId: id,
          after: { reason: 'missing_telegram_identity' },
        });
        return 'missingIdentity' as const;
      }
      if (row.telegramUserId !== input.telegramUserId || row.telegramChatId !== input.telegramChatId) {
        await this.repository.markFailed(tx, id, now);
        await this.audit.record(tx, {
          actorType: AuditActorType.system,
          action: 'auth.telegram.contact.conflict',
          entityType: 'TelegramAuthChallenge',
          entityId: id,
          after: { reason: 'telegram_identity_mismatch' },
        });
        return 'telegramConflict' as const;
      }
      const existingUser = await tx.user.findFirst({
        where: { telegramId: input.telegramUserId, deletedAt: null },
        select: { id: true, phone: true },
      });
      if (existingUser !== null && existingUser.phone !== row.phone) {
        await this.repository.markFailed(tx, id, now);
        await this.audit.record(tx, {
          actorType: AuditActorType.system,
          action: 'auth.telegram.contact.conflict',
          entityType: 'TelegramAuthChallenge',
          entityId: id,
          after: { reason: 'existing_telegram_account_phone_mismatch' },
        });
        return 'telegramConflict' as const;
      }
      const expectedHash = createHash('sha256').update(row.phone).digest('hex');
      if (expectedHash !== input.phoneHash) {
        await this.repository.markFailed(tx, id, now);
        await this.audit.record(tx, {
          actorType: AuditActorType.system,
          action: 'auth.telegram.contact.failed',
          entityType: 'TelegramAuthChallenge',
          entityId: id,
          after: { reason: 'phone_hash_mismatch' },
        });
        return 'phoneMismatch' as const;
      }
      if (row.status !== 'pending' && row.status !== 'contact_received' && row.status !== 'verified') {
        return 'invalid' as const;
      }
      if (row.status === 'pending') {
        const updated = await this.repository.markContactReceived(tx, id, input.telegramUserId, input.telegramChatId, now);
        if (updated === 0) {
          return 'invalid' as const;
        }
      }
      const verified = await this.repository.markVerified(tx, id, now);
      if (verified === 0 && row.status !== 'verified') {
        const latest = await this.repository.findById(tx, id);
        if (latest === null || latest.status !== 'verified') {
          return 'invalid' as const;
        }
      }
      await this.audit.record(tx, {
        actorType: AuditActorType.system,
        action: 'auth.telegram.contact.received',
        entityType: 'TelegramAuthChallenge',
        entityId: id,
      });
      return 'success' as const;
    });

    switch (outcome) {
      case 'success':
        return;
      case 'expired':
        throw new UnauthorizedException({ code: 'AUTH_CHALLENGE_EXPIRED' });
      case 'missingIdentity':
      case 'invalid':
        throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
      case 'telegramConflict':
        throw new UnauthorizedException({ code: 'AUTH_TELEGRAM_CONFLICT' });
      case 'phoneMismatch':
        throw new UnauthorizedException({ code: 'AUTH_CHALLENGE_FAILED' });
    }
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
    // Transaction outcome contract for complete():
    // - Committed domain failure states (challenge marked failed/expired,
    //   sanitized audit records) commit when the transaction returns normally.
    // - User creation, session/refresh-token issuance, identity binding and
    //   credential issuance occur only after all final checks and successful
    //   challenge consumption. Any throw (including infrastructure or issuance
    //   failures) rolls back challenge consumption, user creation and identity
    //   binding. Logical conflicts return normally after marking the challenge
    //   failed, so their audit records commit.
    const outcome = await this.repository.transaction(async (tx) => {
      await this.repository.expireStale(tx, now);
      const row = await this.repository.findById(tx, id);
      if (row === null) {
        return { kind: 'invalid' as const };
      }
      if (row.browserBindingHash !== input.bindingHash) {
        return { kind: 'invalid' as const };
      }
      if (row.status !== 'verified') {
        return { kind: 'invalid' as const };
      }
      if (row.expiresAt.getTime() <= now.getTime()) {
        await this.repository.expireStale(tx, now);
        return { kind: 'expired' as const };
      }

      const phone = row.phone;
      const activeUser = await tx.user.findFirst({
        where: { phone, deletedAt: null, status: 'active' },
        select: { id: true, status: true, deletedAt: true, fullName: true, telegramId: true },
        orderBy: { createdAt: 'asc' },
      });
      const anyUser = activeUser ?? await tx.user.findFirst({
        where: { phone },
        select: { id: true, status: true, deletedAt: true, fullName: true, telegramId: true },
        orderBy: { createdAt: 'asc' },
      });

      if (anyUser !== null && (anyUser.status !== 'active' || anyUser.deletedAt !== null)) {
        await this.repository.markFailed(tx, id, now);
        await this.audit.record(tx, {
          actorType: AuditActorType.system,
          action: 'auth.telegram.completed.blocked',
          entityType: 'TelegramAuthChallenge',
          entityId: id,
          after: { reason: 'inactive_or_deleted_account' },
        });
        return { kind: 'accountRestricted' as const };
      }

      // Final conflict checks happen before any user creation or consumption.
      if (row.telegramUserId !== null) {
        const existingTelegramUser = await tx.user.findFirst({
          where: { telegramId: row.telegramUserId },
          select: { id: true },
        });
        if (existingTelegramUser !== null && (anyUser === null || existingTelegramUser.id !== anyUser.id)) {
          await this.repository.markFailed(tx, id, now);
          await this.audit.record(tx, {
            actorType: AuditActorType.system,
            action: 'auth.telegram.completed.conflict',
            entityType: 'TelegramAuthChallenge',
            entityId: id,
            after: { reason: 'telegram_id_assigned_to_another_account' },
          });
          return { kind: 'telegramConflict' as const };
        }
        if (anyUser !== null && anyUser.telegramId !== null && anyUser.telegramId !== row.telegramUserId) {
          await this.repository.markFailed(tx, id, now);
          await this.audit.record(tx, {
            actorType: AuditActorType.system,
            action: 'auth.telegram.completed.conflict',
            entityType: 'TelegramAuthChallenge',
            entityId: id,
            after: { reason: 'user_already_has_different_telegram_id' },
          });
          return { kind: 'telegramConflict' as const };
        }
      }

      const isNewUser = anyUser === null;
      let fullName = '';
      if (isNewUser) {
        fullName = typeof input.fullName === 'string' ? input.fullName.trim() : '';
        if (fullName.length === 0 || fullName.length > 150) {
          return { kind: 'validation' as const };
        }
      }

      // Consume before creating a user, so a failed consumption leaves no user.
      const consumed = await this.repository.consume(tx, id, now);
      if (consumed === 0) {
        return { kind: 'invalid' as const };
      }

      let userId: string;
      if (isNewUser) {
        userId = canonicalUuid(randomUUID())!;
        await tx.user.create({
          data: {
            id: userId,
            phone,
            fullName,
            status: 'active',
            preferredLanguage: 'uz-Latn',
            deletedAt: null,
            lastLoginAt: now,
            ...(row.telegramUserId === null ? {} : { telegramId: row.telegramUserId }),
          },
        });
      } else {
        userId = anyUser!.id;
        const updatedCount = row.telegramUserId !== null
          ? (await tx.user.updateMany({
              where: {
                id: userId,
                OR: [{ telegramId: null }, { telegramId: row.telegramUserId }],
              },
              data: { telegramId: row.telegramUserId, lastLoginAt: now },
            })).count
          : (await tx.user.updateMany({
              where: { id: userId },
              data: { lastLoginAt: now },
            })).count;
        if (updatedCount !== 1) {
          await this.repository.markFailed(tx, id, now);
          await this.audit.record(tx, {
            actorType: AuditActorType.system,
            action: 'auth.telegram.completed.conflict',
            entityType: 'TelegramAuthChallenge',
            entityId: id,
            after: { reason: 'conditional_identity_update_failed' },
          });
          return { kind: 'telegramConflict' as const };
        }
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

      return { kind: 'success' as const, issued };
    });

    switch (outcome.kind) {
      case 'success':
        return {
          accessToken: outcome.issued.accessToken,
          refreshToken: outcome.issued.refreshToken,
          tokenType: outcome.issued.tokenType,
          expiresIn: outcome.issued.expiresIn,
        };
      case 'expired':
        throw new UnauthorizedException({ code: 'AUTH_CHALLENGE_EXPIRED' });
      case 'accountRestricted':
        throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
      case 'telegramConflict':
        throw new UnauthorizedException({ code: 'AUTH_TELEGRAM_CONFLICT' });
      case 'validation':
        throw new BadRequestException({ code: 'VALIDATION_ERROR' });
      case 'invalid':
      default:
        throw new UnauthorizedException({ code: 'AUTH_INVALID_CHALLENGE' });
    }
  }
}