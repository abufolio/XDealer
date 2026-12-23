import { Inject, Injectable } from '@nestjs/common';

import type { Prisma } from '../generated/prisma/client.js';
import { Prisma as PrismaNamespace } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface CreateOtpInput {
  readonly id: string;
  readonly phone: string;
  readonly purpose: 'login' | 'registration';
  readonly codeHash: string;
  readonly keyVersion: number;
  readonly expiresAt: Date;
  readonly maxAttempts: number;
  readonly ipHash?: string;
  readonly userAgent?: string;
}

export interface CreateGrantInput {
  readonly id: string;
  readonly phone: string;
  readonly purpose: 'login' | 'registration';
  readonly tokenHash: string;
  readonly expiresAt: Date;
  readonly ipHash?: string;
  readonly userAgent?: string;
}

@Injectable()
export class OtpRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  transaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => operation(tx), {
      isolationLevel: PrismaNamespace.TransactionIsolationLevel.ReadCommitted,
    });
  }

  async createOtp(tx: Prisma.TransactionClient, input: CreateOtpInput): Promise<void> {
    await tx.otpCode.create({
      data: {
        id: input.id,
        phone: input.phone,
        purpose: input.purpose,
        codeHash: input.codeHash,
        keyVersion: input.keyVersion,
        expiresAt: input.expiresAt,
        maxAttempts: input.maxAttempts,
        ...(input.ipHash === undefined ? {} : { ipHash: input.ipHash }),
        ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
      },
    });
  }

  async supersedePreviousOtps(
    tx: Prisma.TransactionClient,
    phone: string,
    purpose: 'login' | 'registration',
    now: Date,
  ): Promise<void> {
    await tx.otpCode.updateMany({
      where: { phone, purpose, consumedAt: null },
      data: { consumedAt: now },
    });
  }

  async findLatestActiveOtp(
    tx: Prisma.TransactionClient,
    phone: string,
    purpose: 'login' | 'registration',
  ): Promise<{
    id: string;
    codeHash: string;
    keyVersion: number;
    expiresAt: Date;
    attemptCount: number;
    maxAttempts: number;
    consumedAt: Date | null;
    createdAt: Date;
  } | null> {
    return tx.otpCode.findFirst({
      where: { phone, purpose },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        codeHash: true,
        keyVersion: true,
        expiresAt: true,
        attemptCount: true,
        maxAttempts: true,
        consumedAt: true,
        createdAt: true,
      },
    });
  }

  async findLatestOtp(
    tx: Prisma.TransactionClient,
    phone: string,
    purpose: 'login' | 'registration',
  ): Promise<{ createdAt: Date } | null> {
    return tx.otpCode.findFirst({
      where: { phone, purpose },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
  }

  async incrementOtpAttempt(
    tx: Prisma.TransactionClient,
    id: string,
    maxAttempts: number,
    now: Date,
  ): Promise<number> {
    const result = await tx.otpCode.updateMany({
      where: {
        id,
        consumedAt: null,
        expiresAt: { gt: now },
        attemptCount: { lt: maxAttempts },
      },
      data: { attemptCount: { increment: 1 } },
    });
    return result.count;
  }

  async consumeOtp(tx: Prisma.TransactionClient, id: string, now: Date): Promise<number> {
    const result = await tx.otpCode.updateMany({
      where: { id, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });
    return result.count;
  }

  async createGrant(tx: Prisma.TransactionClient, input: CreateGrantInput): Promise<void> {
    await tx.verificationGrant.create({
      data: {
        id: input.id,
        phone: input.phone,
        purpose: input.purpose,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        ...(input.ipHash === undefined ? {} : { ipHash: input.ipHash }),
        ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
      },
    });
  }

  async findGrantByHash(
    tx: Prisma.TransactionClient,
    tokenHash: string,
  ): Promise<{ id: string; phone: string; purpose: 'login' | 'registration'; expiresAt: Date; consumedAt: Date | null } | null> {
    const row = await tx.verificationGrant.findUnique({
      where: { tokenHash },
      select: { id: true, phone: true, purpose: true, expiresAt: true, consumedAt: true },
    });
    if (row === null) {
      return null;
    }
    return {
      id: row.id,
      phone: row.phone,
      purpose: row.purpose as 'login' | 'registration',
      expiresAt: row.expiresAt,
      consumedAt: row.consumedAt,
    };
  }

  async consumeGrant(tx: Prisma.TransactionClient, id: string, now: Date): Promise<number> {
    const result = await tx.verificationGrant.updateMany({
      where: { id, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });
    return result.count;
  }

  async findUserByPhone(
    tx: Prisma.TransactionClient,
    phone: string,
  ): Promise<{ id: string; status: string; deletedAt: Date | null; fullName: string } | null> {
    return tx.user.findFirst({
      where: { phone },
      select: { id: true, status: true, deletedAt: true, fullName: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  async cleanupExpired(
    tx: Prisma.TransactionClient,
    cutoff: Date,
    batchSize: number,
  ): Promise<{ otpCodes: number; verificationGrants: number; rateLimitAttempts: number }> {
    const otpCodes = await tx.$executeRaw`
      DELETE FROM otp_codes
      WHERE id IN (
        SELECT id FROM otp_codes
        WHERE expires_at < ${cutoff}
           OR (consumed_at IS NOT NULL AND consumed_at < ${cutoff})
        ORDER BY created_at ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
    `;
    const verificationGrants = await tx.$executeRaw`
      DELETE FROM verification_grants
      WHERE id IN (
        SELECT id FROM verification_grants
        WHERE expires_at < ${cutoff}
           OR (consumed_at IS NOT NULL AND consumed_at < ${cutoff})
        ORDER BY created_at ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
    `;
    const rateLimitAttempts = await tx.$executeRaw`
      DELETE FROM otp_rate_limit_attempts
      WHERE id IN (
        SELECT id FROM otp_rate_limit_attempts
        WHERE attempted_at < clock_timestamp() - INTERVAL '5 minutes'
        ORDER BY attempted_at ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
    `;
    return {
      otpCodes: Number(otpCodes),
      verificationGrants: Number(verificationGrants),
      rateLimitAttempts: Number(rateLimitAttempts),
    };
  }
}
