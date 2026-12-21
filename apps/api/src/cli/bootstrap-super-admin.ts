import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';

import { AppModule } from '../app.module.js';
import { loadConfig } from '../config/env.js';
import { PlatformOperatorBootstrapService } from '../admin/platform-operator.bootstrap.js';

function readArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const direct = process.argv.find((value) => value.startsWith(prefix));
  if (direct !== undefined) {
    return direct.slice(prefix.length);
  }
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0) {
    return process.argv[index + 1];
  }
  return undefined;
}

async function main(): Promise<void> {
  loadConfig(process.env);
  const userId = readArg('user-id');
  if (userId === undefined || userId.trim() === '') {
    throw new Error('Missing required --user-id.');
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const service = app.get(PlatformOperatorBootstrapService);
    const report = await service.bootstrapFirstSuperAdmin(userId);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\\n`);
  } finally {
    await app.close();
  }
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\\n`);
  process.exitCode = 1;
});
