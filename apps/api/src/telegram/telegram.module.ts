import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module.js';
import { TelegramInboxRepository } from './telegram-inbox.repository.js';
import { TelegramWebhookController } from './telegram-webhook.controller.js';
import { TelegramWebhookService } from './telegram-webhook.service.js';

export interface TelegramModuleOptions {
  readonly enabled?: boolean;
  readonly http?: boolean;
}

/**
 * Conditional Telegram HTTP boundary.
 *
 * The module stays inactive unless explicitly enabled. Controllers are only
 * registered for HTTP application contexts, so CLI contexts never expose the
 * webhook route.
 */
@Module({})
export class TelegramModule {
  static register(options: TelegramModuleOptions = {}): DynamicModule {
    const enabled = options.enabled === true;
    const http = options.http !== false;
    return {
      module: TelegramModule,
      imports: enabled ? [PrismaModule] : [],
      controllers: enabled && http ? [TelegramWebhookController] : [],
      providers: enabled ? [TelegramInboxRepository, TelegramWebhookService] : [],
      exports: enabled ? [TelegramWebhookService] : [],
    };
  }
}