import 'reflect-metadata';

import { createApplication } from './app.factory.js';
import { ConfigValidationError, loadConfig } from './config/env.js';
import { createAppLogger } from './logging/logger.js';

async function bootstrap(): Promise<void> {
  // Validate before the application exists: an invalid environment must never
  // bind a port. The error lists variable names and rules, never values.
  const config = loadConfig(process.env);
  const logger = createAppLogger(config);

  const app = await createApplication(config, logger);
  // The address comes from `HOST`. The default is loopback; a container
  // deployment sets `HOST=0.0.0.0` explicitly.
  await app.listen(config.port, config.host);
  logger.log(`API listening on http://${config.host}:${config.port} (${config.nodeEnv})`);
}

try {
  await bootstrap();
} catch (error) {
  if (error instanceof ConfigValidationError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
