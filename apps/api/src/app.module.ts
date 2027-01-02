import { Module } from '@nestjs/common';

import { AdminModule } from './admin/admin.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CompaniesModule } from './companies/companies.module.js';
import { CompanyMembersModule } from './company-members/company-members.module.js';
import { ContactEventsModule } from './contact-events/contact-events.module.js';
import { DealerOffersModule } from './dealer-offers/dealer-offers.module.js';
import { AppConfigModule } from './config/config.module.js';
import { HealthModule } from './health/health.module.js';
import { ProductsModule } from './products/products.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { StoreSearchModule } from './store-search/store-search.module.js';
import { TelegramModule } from './telegram/telegram.module.js';
import type { TelegramWorkerHandler } from './telegram/telegram-worker.service.js';
import type { TelegramBotApiTransport } from './telegram/telegram.types.js';
import { getConfig } from './config/env.js';

import type { DynamicModule } from '@nestjs/common';

export interface AppModuleOptions {
  readonly testMode?: boolean;
  readonly httpMode?: boolean;
  readonly telegramPollerHandler?: TelegramWorkerHandler;
  readonly telegramPollerTransport?: TelegramBotApiTransport;
  readonly telegramPollerOwnerUserId?: unknown;
}

@Module({})
export class AppModule {
  static register(options: AppModuleOptions = {}): DynamicModule {
    const config = getConfig();
    const owner = config.telegram.ownerUserId ?? options.telegramPollerOwnerUserId;
    const telegramImports = config.telegram.enabled
      ? [
          TelegramModule.register({
            enabled: true,
            http: options.httpMode !== false,
            poller: config.telegram.pollerEnabled && options.httpMode !== false,
            ...(options.telegramPollerHandler !== undefined
              ? { pollerHandler: options.telegramPollerHandler }
              : {}),
            ...(options.telegramPollerTransport !== undefined
              ? { pollerTransport: options.telegramPollerTransport }
              : {}),
            ...(owner !== undefined
              ? { pollerOwnerUserId: owner }
              : {}),
          }),
        ]
      : [];
    return {
      module: AppModule,
      imports: [
        AppConfigModule,
        PrismaModule,
        AuthModule.register({ testMode: options.testMode === true }),
        HealthModule,
        AuditModule,
        AdminModule,
        CompaniesModule,
        CompanyMembersModule,
        DealerOffersModule,
        ProductsModule,
        StoreSearchModule,
        ContactEventsModule,
        ...telegramImports,
      ],
    };
  }
}
