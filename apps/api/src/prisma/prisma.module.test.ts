import 'reflect-metadata';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadConfig } from '../config/env.js';
import { PrismaModule } from './prisma.module.js';
import { PrismaService } from './prisma.service.js';

const ENV: Record<string, string> = {
  NODE_ENV: 'test',
  PORT: '4000',
  API_BASE_URL: 'http://localhost:4000',
  WEB_BASE_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
};

const mockPrisma = { $queryRaw: vi.fn() };

@Module({
  providers: [
    { provide: PrismaService, useValue: mockPrisma },
    {
      provide: 'PRISMA_CONSUMER',
      inject: [PrismaService],
      useFactory: (prisma: PrismaService): PrismaService => prisma,
    },
  ],
  exports: [PrismaService],
})
class MockPrismaModule {}

describe('PrismaModule', () => {
  beforeEach(() => {
    loadConfig(ENV);
  });

  it('resolves the provider and runs its shutdown hook when the context closes', async () => {
    const context = await NestFactory.createApplicationContext(PrismaModule, { logger: false });

    try {
      const service = context.get(PrismaService);
      expect(typeof service.onApplicationShutdown).toBe('function');

      const disconnect = vi.fn().mockResolvedValue(undefined);
      (service as unknown as { $disconnect: () => Promise<void> }).$disconnect = disconnect;
      await context.close();
      expect(disconnect).toHaveBeenCalledOnce();
    } finally {
      await context.close().catch(() => undefined);
    }
  });

  it('lets a test module replace the provider with a mock', async () => {
    const context = await NestFactory.createApplicationContext(MockPrismaModule, {
      logger: false,
    });

    try {
      expect(context.get(PrismaService)).toBe(mockPrisma);
      expect(context.get('PRISMA_CONSUMER')).toBe(mockPrisma);
    } finally {
      await context.close();
    }
  });
});
