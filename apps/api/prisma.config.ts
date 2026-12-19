import { defineConfig } from 'prisma/config';

/**
 * Prisma 7 CLI configuration for the API package.
 *
 * The API does not load `.env` by itself. Pass the environment to the CLI,
 * for example `node --env-file=.env ...` or export the variables in the shell.
 * The datasource URL is read from the same `DATABASE_URL` that
 * `apps/api/src/config/env.ts` validates at startup.
 *
 * Database Freeze and Initial Migrations are still NO-GO. This file does not
 * authorize a migration, a database connection, `db push` or seeding.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Keep config loading usable for `prisma validate`/`generate` without a URL.
    // Database-connecting commands still fail when the value is empty.
    url: process.env.DATABASE_URL ?? '',
  },
});
