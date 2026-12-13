import { Global, Module } from '@nestjs/common';

import { getConfig } from './env.js';
import type { AppConfig } from './env.js';

/** Injection token for the validated configuration. */
export const APP_CONFIG = 'APP_CONFIG';

/**
 * Exposes the configuration that `main.ts` validated before startup.
 * The provider never re-reads `process.env`.
 */
@Global()
@Module({
  providers: [{ provide: APP_CONFIG, useFactory: (): AppConfig => getConfig() }],
  exports: [APP_CONFIG],
})
export class AppConfigModule {}
