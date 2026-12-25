import { Injectable } from '@nestjs/common';
import type { OnApplicationShutdown } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

import type { AppConfig } from '../config/env.js';
import { PrismaClient } from '../generated/prisma/client.js';

/**
 * The only Prisma Client instance for the API process.
 *
 * Lifecycle:
 * - Construction creates the `pg.Pool` from the validated configuration and
 *   passes it to the adapter; no socket is opened. Prisma connects lazily on
 *   the first query, so startup and tests without a real PostgreSQL server do
 *   not hang or fail.
 * - `onApplicationShutdown` runs after Nest closes the HTTP server during
 *   `app.close()` and shutdown hooks enabled in `app.factory.ts`, so in-flight
 *   requests drain before database connections close. It disconnects Prisma
 *   and always ends the pool, including when Prisma reports a disconnect
 *   error.
 *
 * Business code must use the generated model API. The partial-unique inputs
 * listed in the Task 02.45 audit H-1 finding stay forbidden until the owning
 * repositories implement the reviewed rules.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationShutdown {
  private readonly pool: Pool;

  constructor(config: AppConfig) {
    const pool = new Pool({
      connectionString: config.database.url,
      max: config.database.poolSize,
    });
    const adapter = new PrismaPg(pool);
    super({ adapter });
    this.pool = pool;
  }

  async onApplicationShutdown(): Promise<void> {
    try {
      await this.$disconnect();
    } finally {
      await this.pool.end();
    }
  }
}
