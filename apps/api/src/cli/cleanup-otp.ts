import 'reflect-metadata';

import { pathToFileURL } from 'node:url';

import { NestFactory } from '@nestjs/core';

import { AppModule } from '../app.module.js';
import { loadConfig } from '../config/env.js';
import { OtpCleanupService } from '../auth/otp-cleanup.service.js';

export interface CleanupCliOptions {
  readonly batchSize: number;
  readonly retentionDays: number;
  readonly maxBatches: number;
  readonly confirmProduction: boolean;
}

const MAX_BATCH_SIZE = 10000;
const MAX_RETENTION_DAYS = 365;
const MAX_BATCH_COUNT = 100;

function readArg(name: string, argv: readonly string[]): string | undefined {
  const prefix = `--${name}=`;
  const direct = argv.find((value) => value.startsWith(prefix));
  if (direct !== undefined) {
    return direct.slice(prefix.length);
  }
  const index = argv.indexOf(`--${name}`);
  if (index >= 0) {
    return argv[index + 1];
  }
  return undefined;
}

function readIntegerArg(name: string, defaultValue: number, argv: readonly string[]): number {
  const raw = readArg(name, argv);
  if (raw === undefined) {
    return defaultValue;
  }
  if (!/^-?[0-9]+$/.test(raw)) {
    throw new Error(`--${name} must be a finite integer.`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw new Error(`--${name} must be a safe integer.`);
  }
  return value;
}

export function parseCleanupArgs(argv: readonly string[] = process.argv): CleanupCliOptions {
  const batchSize = readIntegerArg('batch-size', 1000, argv);
  const retentionDays = readIntegerArg('retention-days', 7, argv);
  const maxBatches = readIntegerArg('max-batches', 10, argv);
  const confirmProduction = argv.includes('--confirm-production');

  if (batchSize < 1 || batchSize > MAX_BATCH_SIZE) {
    throw new Error(`--batch-size must be between 1 and ${MAX_BATCH_SIZE}.`);
  }
  if (retentionDays < 0 || retentionDays > MAX_RETENTION_DAYS) {
    throw new Error(`--retention-days must be between 0 and ${MAX_RETENTION_DAYS}.`);
  }
  if (maxBatches < 1 || maxBatches > MAX_BATCH_COUNT) {
    throw new Error(`--max-batches must be between 1 and ${MAX_BATCH_COUNT}.`);
  }

  return { batchSize, retentionDays, maxBatches, confirmProduction };
}

export function assertProductionCleanupAllowed(isProduction: boolean, confirmProduction: boolean): void {
  if (isProduction && !confirmProduction) {
    throw new Error('Production cleanup requires --confirm-production.');
  }
}

async function main(): Promise<void> {
  const options = parseCleanupArgs(process.argv);
  const config = loadConfig(process.env);
  assertProductionCleanupAllowed(config.isProduction, options.confirmProduction);

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const service = app.get(OtpCleanupService);
    const report = await service.cleanup({
      batchSize: options.batchSize,
      retentionDays: options.retentionDays,
      maxBatches: options.maxBatches,
    });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\\n`);
  } finally {
    await app.close();
  }
}

const isMainModule =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  void main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\\n`);
    process.exitCode = 1;
  });
}
