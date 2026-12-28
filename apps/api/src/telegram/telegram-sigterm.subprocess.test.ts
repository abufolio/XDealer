import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const DATABASE_URL = (process.env.DATABASE_URL ?? '').trim();
const REQUIRED_MODE = process.env.TELEGRAM_SIGTERM_REQUIRED === '1';

if (REQUIRED_MODE && DATABASE_URL.length === 0) {
  throw new Error('TELEGRAM_SIGTERM_REQUIRED=1 requires a non-empty DATABASE_URL.');
}

const describeSubprocess = DATABASE_URL.length > 0 ? describe : describe.skip;
const REQUIRED_DIST_ARTIFACTS = [
  'dist/app.factory.js',
  'dist/config/env.js',
  'dist/logging/logger.js',
  'dist/telegram/telegram-poller.service.js',
  'dist/telegram/telegram-inbox.repository.js',
  'dist/prisma/prisma.service.js',
];

describeSubprocess('telegram subprocess SIGTERM', () => {
  it('exits within bounded time after SIGTERM during a gated worker transaction', async () => {
    const missingArtifacts = REQUIRED_DIST_ARTIFACTS.filter(
      artifact => !existsSync(join(process.cwd(), artifact)),
    );
    if (missingArtifacts.length > 0) {
      throw new Error(
        `Telegram SIGTERM test requires compiled API artifacts; missing: ${missingArtifacts.join(', ')}`,
      );
    }

    const script = `
import { createApplication } from ${JSON.stringify(process.cwd() + '/dist/app.factory.js')};
import { loadConfig } from ${JSON.stringify(process.cwd() + '/dist/config/env.js')};
import { createAppLogger } from ${JSON.stringify(process.cwd() + '/dist/logging/logger.js')};

const config = loadConfig(process.env);
const logger = createAppLogger(config);
import { TelegramPollerService } from ${JSON.stringify(process.cwd() + '/dist/telegram/telegram-poller.service.js')};
import { TelegramInboxRepository } from ${JSON.stringify(process.cwd() + '/dist/telegram/telegram-inbox.repository.js')};
import { PrismaService } from ${JSON.stringify(process.cwd() + '/dist/prisma/prisma.service.js')};
const transport = {
  async sendMessage() { return { outcome: 'message_sent', messageId: 1 }; },
  async answerCallbackQuery() { return { outcome: 'callback_answered' }; },
};
let release;
const gate = new Promise(resolve => { release = resolve; });
let committed = false;
const handler = async tx => {
  await tx.$queryRawUnsafe('SELECT 1');
  console.log('TX_ACTIVE');
  await gate;
  await tx.$queryRawUnsafe('SELECT 1');
};
const app = await createApplication(config, logger, {
  telegramPollerHandler: handler, telegramPollerTransport: transport,
});
const poller = app.get(TelegramPollerService);
const prisma = app.get(PrismaService);
const inbox = app.get(TelegramInboxRepository);
// Exercise the real worker and Prisma transaction without touching inbox data.
const row = {
  id: '11111111-2222-4333-8444-555555555555', updateId: 1n, schemaVersion: 1,
  status: 'processing', eventType: 'command.start', updateType: 'message',
  telegramUserId: 42n, telegramChatId: 42n, callbackQueryId: null,
  payload: { kind: 'command', command: 'start' }, attemptCount: 1,
  fencingToken: 1n, leaseExpiresAt: new Date(Date.now() + 30000),
};
inbox.finalizeExhausted = async () => [];
inbox.claimNext = async leaseOwner => ({ ...row, leaseOwner });
inbox.renewLease = async () => true;
inbox.completeWithDomain = async (fence, mutate) => {
  const result = await inbox.transaction(tx => mutate(tx, { ...row, ...fence }));
  committed = true;
  console.log('TX_COMMITTED');
  return result;
};
const unexpected = async () => { throw new Error('unexpected inbox access'); };
inbox.fail = inbox.findById = inbox.reclaimExpired = inbox.scheduleRetry = unexpected;
const drain = poller.beforeApplicationShutdown.bind(poller);
poller.beforeApplicationShutdown = async () => {
  if (!poller.getStatus().inFlight) throw new Error('expected active work');
  const pending = drain();
  console.log('DRAIN_STARTED');
  release();
  await pending;
  if (!committed || poller.state !== 'stopped' || poller.getStatus().processedCount !== 1) throw new Error('incomplete drain');
  console.log('DRAIN_DONE');
};
const disconnect = prisma.onApplicationShutdown.bind(prisma);
prisma.onApplicationShutdown = async () => {
  if (!committed || poller.state !== 'stopped') throw new Error('early disconnect');
  await disconnect();
  if (!prisma.pool.ended) throw new Error('pool still open');
  await new Promise(resolve => process.stdout.write('POOL_CLOSED\\n', resolve));
};
await app.listen(0, config.host);
`;

    const env = {
      DATABASE_URL,
      NODE_ENV: 'test',
      PORT: '45123',
      HOST: '127.0.0.1',
      API_BASE_URL: 'http://127.0.0.1:45123',
      WEB_BASE_URL: 'http://127.0.0.1:3000',
      CORS_ORIGINS: 'http://127.0.0.1:3000',
      DATABASE_POOL_SIZE: '2',
      LOG_LEVEL: 'silent',
      TELEGRAM_ENABLED: 'true',
      TELEGRAM_POLLER_ENABLED: 'true',
      TELEGRAM_BOT_TOKEN: `123456789:${'A'.repeat(35)}`,
      TELEGRAM_WEBHOOK_SECRET: 'a'.repeat(32),
    };

    const child = spawn(process.execPath, ['--input-type=module', '--eval', script], { env, stdio: ['ignore', 'pipe', 'pipe'] });

    let output = '';
    let signalled = false;
    child.stderr.resume(); // Never copy provider diagnostics to test output.
    const closed = new Promise<void>(resolve => child.once('close', () => resolve()));
    try {
      const exit = await new Promise<{ code: number | null; signal: string | null }>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('SIGTERM lifecycle timeout')), 50000);
        child.once('error', error => { clearTimeout(timer); reject(error); });
        child.stdout.on('data', (chunk: Buffer) => {
          output += chunk.toString();
          if (!signalled && output.includes('TX_ACTIVE')) {
            signalled = true;
            if (!child.kill('SIGTERM')) reject(new Error('SIGTERM delivery failed'));
          }
        });
        child.on('close', (code, signal) => {
          clearTimeout(timer);
          resolve({ code, signal });
        });
      });
      expect(signalled).toBe(true);
      expect(output).toMatch(/TX_ACTIVE.*DRAIN_STARTED.*TX_COMMITTED.*DRAIN_DONE.*POOL_CLOSED/s);
      // Nest re-raises SIGTERM after all shutdown hooks finish on Linux.
      expect(exit).toEqual({ code: null, signal: 'SIGTERM' });
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await closed;
    }
  }, 60000);
});
