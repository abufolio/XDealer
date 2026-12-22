import 'reflect-metadata';

import { createApplication } from './app.factory.js';
import { loadConfig } from './config/env.js';
import { createAppLogger } from './logging/logger.js';
import { assertDisposableE2eDatabase } from './e2e/database-safety.js';

async function bootstrap(): Promise<void> {
  const config = loadConfig(process.env);
  await assertDisposableE2eDatabase(config);
  const logger = createAppLogger(config);
  const app = await createApplication(config, logger, { testMode: true });
  await app.listen(config.port, config.host);
  logger.log(`E2E API listening on http://${config.host}:${config.port}`);
}

try {
  await bootstrap();
} catch (error) {
  console.error(error);
  process.exit(1);
}