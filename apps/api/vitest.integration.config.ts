import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'src/auth/refresh-token.pg.test.ts',
      'src/products/products.pg.test.ts',
      'src/admin/authorization-catalog.provisioning.pg.test.ts',
      'src/admin/platform-operator.bootstrap.pg.test.ts',
      'src/admin/company-verification.pg.test.ts',
      'src/admin/admin-companies-read.pg.test.ts',
      'src/admin/admin-backend-acceptance.pg.test.ts',
      'src/auth/otp.pg.test.ts',
      'src/auth/otp-rate-limit.pg.test.ts',
      'src/auth/telegram-challenge-rate-limit.pg.test.ts',
      'src/dealer-offers/dealer-offers.pg.test.ts',
      'src/companies/companies.pg.test.ts',
      'src/store-search/store-search.pg.test.ts',
      'src/contact-events/contact-events.pg.test.ts',
      'src/database/partial-unique-indexes.pg.test.ts',
      'src/database/check-constraints.pg.test.ts',
      'src/telegram/telegram-schema.pg.test.ts',
      'src/telegram/telegram-repositories.pg.test.ts',
      'src/telegram/telegram-webhook.pg.test.ts',
      'src/telegram/telegram-phase-1b-8a.pg.test.ts',
      'src/telegram/telegram-worker.pg.test.ts',
      'src/telegram/telegram-poller.pg.test.ts',
      'src/telegram/telegram-command-handler.pg.test.ts',
    ],
    testTimeout: 60000,
    hookTimeout: 60000,
    fileParallelism: false,
  },
});