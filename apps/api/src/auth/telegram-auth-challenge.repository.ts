import { Inject, Injectable } from '@nestjs/common';

import type { Prisma } from '../generated/prisma/client.js';
import { Prisma as PrismaNamespace } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface CreateTelegramAuthChallengeInput {
  readonly id: string;
  readonly phone: string;
  readonly browserBindingHash: string;
  readonly status: string;
  readonly expiresAt: Date;
  readonly ipHash?: string;
  readonly userAgent?: string;
}

@Injectable()
export class TelegramAuthChallengeRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  transaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => operation(tx), {
      isolationLevel: PrismaNamespace.TransactionIsolationLevel.ReadCommitted,
    });
  }

  async create(tx: Prisma.TransactionClient, input: CreateTelegramAuthChallengeInput): Promise<void> {
    await tx.telegramAuthChallenge.create({
      data: {
        id: input.id,
        phone: input.phone,
        browserBindingHash: input.browserBindingHash,
        status: input.status,
        expiresAt: input.expiresAt,
        ...(input.ipHash === undefined ? {} : { ipHash: input.ipHash }),
        ...(input.userAgent === undefined ? {} : { userAgent: input.userAgent }),
      },
    });
  }

  async findById(tx: Prisma.TransactionClient, id: string): Promise<{
    id: string;
    phone: string;
    browserBindingHash: string;
    telegramChatId: bigint | null;
    telegramUserId: bigint | null;
    status: string;
    expiresAt: Date;
    consumedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  } | null> {
    const row = await tx.telegramAuthChallenge.findUnique({
      where: { id },
      select: {
        id: true,
        phone: true,
        browserBindingHash: true,
        telegramChatId: true,
        telegramUserId: true,
        status: true,
        expiresAt: true,
        consumedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (row === null) {
      return null;
    }
    return {
      id: row.id,
      phone: row.phone,
      browserBindingHash: row.browserBindingHash,
      telegramChatId: row.telegramChatId,
      telegramUserId: row.telegramUserId,
      status: row.status,
      expiresAt: row.expiresAt,
      consumedAt: row.consumedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async markContactReceived(
    tx: Prisma.TransactionClient,
    id: string,
    telegramUserId: bigint,
    telegramChatId: bigint,
    now: Date,
  ): Promise<number> {
    const result = await tx.telegramAuthChallenge.updateMany({
      where: { id, status: 'pending', expiresAt: { gt: now } },
      data: { status: 'contact_received', telegramUserId, telegramChatId, updatedAt: now },
    });
    return result.count;
  }

  async markVerified(tx: Prisma.TransactionClient, id: string, now: Date): Promise<number> {
    const result = await tx.telegramAuthChallenge.updateMany({
      where: { id, status: 'contact_received', expiresAt: { gt: now } },
      data: { status: 'verified', updatedAt: now },
    });
    return result.count;
  }

  async consume(tx: Prisma.TransactionClient, id: string, now: Date): Promise<number> {
    const result = await tx.telegramAuthChallenge.updateMany({
      where: { id, status: 'verified', expiresAt: { gt: now }, consumedAt: null },
      data: { status: 'consumed', consumedAt: now, updatedAt: now },
    });
    return result.count;
  }

  async supersedePendingForTelegram(
    tx: Prisma.TransactionClient,
    telegramUserId: bigint,
    exceptId: string,
    now: Date,
  ): Promise<number> {
    const result = await tx.telegramAuthChallenge.updateMany({
      where: {
        telegramUserId,
        status: 'pending',
        id: { not: exceptId },
      },
      data: { status: 'failed', updatedAt: now },
    });
    return result.count;
  }

  async attachTelegramIdentity(
    tx: Prisma.TransactionClient,
    id: string,
    telegramUserId: bigint,
    telegramChatId: bigint,
    now: Date,
  ): Promise<number> {
    const result = await tx.telegramAuthChallenge.updateMany({
      where: { id, status: 'pending', expiresAt: { gt: now } },
      data: { telegramUserId, telegramChatId, updatedAt: now },
    });
    return result.count;
  }

  async findPendingByTelegram(
    tx: Prisma.TransactionClient,
    telegramUserId: bigint,
    telegramChatId: bigint,
    now: Date,
  ): Promise<string | null> {
    const row = await tx.telegramAuthChallenge.findFirst({
      where: {
        telegramUserId,
        telegramChatId,
        status: { in: ['pending', 'contact_received'] },
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    return row?.id ?? null;
  }

  async markFailed(tx: Prisma.TransactionClient, id: string, now: Date): Promise<number> {
    const result = await tx.telegramAuthChallenge.updateMany({
      where: {
        id,
        consumedAt: null,
        status: { in: ['pending', 'contact_received', 'verified'] },
        expiresAt: { gt: now },
      },
      data: { status: 'failed', updatedAt: now },
    });
    return result.count;
  }

  async expireStale(tx: Prisma.TransactionClient, now: Date): Promise<number> {
    const result = await tx.telegramAuthChallenge.updateMany({
      where: { status: { in: ['pending', 'contact_received', 'verified'] }, expiresAt: { lte: now } },
      data: { status: 'expired', updatedAt: now },
    });
    return result.count;
  }
}