import { Module } from '@nestjs/common';

import { APP_CONFIG, AppConfigModule } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { PrismaService } from './prisma.service.js';

/**
 * Exposes the shared PrismaService provider.
 *
 * The provider is created by a factory so the module works with the esbuild
 * test runner (which does not emit decorator metadata) and stays easy to
 * replace with a mock in a test module.
 */
@Module({
  imports: [AppConfigModule],
  providers: [
    {
      provide: PrismaService,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): PrismaService => new PrismaService(config),
    },
  ],
  exports: [PrismaService],
})
export class PrismaModule {}
