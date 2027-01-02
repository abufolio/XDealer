import { Global, Module } from '@nestjs/common';

import {
  COMPANY_LOGO_POLICY,
  type CompanyLogoPolicy,
} from '../common/company-logo-url.js';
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
  providers: [
    { provide: APP_CONFIG, useFactory: (): AppConfig => getConfig() },
    {
      provide: COMPANY_LOGO_POLICY,
      useFactory: (config: AppConfig): CompanyLogoPolicy => ({
        allowedHosts: config.companyLogoAllowedHosts,
        isProduction: config.isProduction,
      }),
      inject: [APP_CONFIG],
    },
  ],
  exports: [APP_CONFIG, COMPANY_LOGO_POLICY],
})
export class AppConfigModule {}
