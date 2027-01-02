import { Module } from '@nestjs/common';
import type { DynamicModule, Provider } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { TelegramInboxRepository } from './telegram-inbox.repository.js';
import { TelegramChatRepository } from './telegram-chat.repository.js';
import { TelegramAuthService } from '../auth/telegram-auth.service.js';
import { TelegramWebhookController } from './telegram-webhook.controller.js';
import { TelegramWebhookService } from './telegram-webhook.service.js';
import { TelegramPollerService } from './telegram-poller.service.js';
import { TelegramWorkerService } from './telegram-worker.service.js';
import type { TelegramWorkerHandler } from './telegram-worker.service.js';
import type { TelegramBotApiTransport } from './telegram.types.js';
import { createTelegramCommandHandler } from './telegram-command-handler.js';

export interface TelegramModuleOptions {
  readonly enabled?: boolean;
  readonly http?: boolean;
  readonly poller?: boolean;
  readonly pollerHandler?: TelegramWorkerHandler;
  readonly pollerTransport?: TelegramBotApiTransport;
  readonly pollerOwnerUserId?: unknown;
  readonly pollerHandlerAvailable?: () => boolean;
}

@Module({})
export class TelegramModule {
  static register(options: TelegramModuleOptions = {}): DynamicModule {
    const enabled = options.enabled === true;
    const http = options.http !== false;
    const poller = enabled && options.poller === true;
    const providers: Provider[] = [];
    if (enabled) {
      providers.push(TelegramInboxRepository, TelegramWebhookService, TelegramChatRepository);
    }
    if (poller) {
      providers.push({
        provide: TelegramPollerService,
        inject: [TelegramInboxRepository, TelegramChatRepository, TelegramAuthService],
        useFactory: (inbox: TelegramInboxRepository, chat: TelegramChatRepository, auth: TelegramAuthService) => {
          const handler: TelegramWorkerHandler =
            options.pollerHandler ?? createTelegramCommandHandler(chat, auth);
          const handlerAvailable =
            () => options.pollerTransport !== undefined && (options.pollerHandlerAvailable?.() ?? true);
          return new TelegramPollerService(inbox, chat, {
            handlerAvailable,
            workerFactory: () =>
              new TelegramWorkerService(inbox, chat, {
                handler,
                ...(options.pollerTransport !== undefined ? { transport: options.pollerTransport } : {}),
                ...(options.pollerOwnerUserId !== undefined ? { ownerUserId: options.pollerOwnerUserId } : {}),
              }),
          });
        },
      });
    }

    return {
      module: TelegramModule,
      imports: enabled ? [PrismaModule, AuthModule] : [],
      controllers: enabled && http ? [TelegramWebhookController] : [],
      providers,
      exports: enabled
        ? poller
          ? [TelegramWebhookService, TelegramPollerService]
          : [TelegramWebhookService]
        : [],
    };
  }
}