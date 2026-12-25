import { Module } from '@nestjs/common';

/**
 * Inactive boundary for the Telegram adapter.
 *
 * Phase 1A intentionally does not register this module in `AppModule`. It
 * exists so later phases can add providers and controllers without changing
 * the application bootstrap in this task.
 */
@Module({})
export class TelegramModule {}