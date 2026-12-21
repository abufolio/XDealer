import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';

import { AppModule } from '../app.module.js';
import { loadConfig } from '../config/env.js';
import { OtpCleanupService } from '../auth/otp-cleanup.service.js';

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
  const batchSize = Number(readArg('batch-size') ?? '1000');
  const retentionDays = Number(readArg('retention-days') ?? '7');
  const maxBatches = Number(readArg('max-batches') ?? '10');

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const service = app.get(OtpCleanupService);
    const report = await service.cleanup({ batchSize, retentionDays, maxBatches });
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
