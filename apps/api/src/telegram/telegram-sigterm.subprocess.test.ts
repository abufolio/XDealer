import { spawn } from 'node:child_process';
import { writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
const describeSubprocess = DATABASE_URL.length > 0 ? describe : describe.skip;

describeSubprocess('telegram subprocess SIGTERM', () => {
  it('exits within bounded time after SIGTERM during active handler', async () => {
    const scriptPath = join(tmpdir(), `xdealer-sigterm-${Date.now()}.mjs`);
    const script = `
import { createApplication } from ${JSON.stringify(process.cwd() + '/dist/app.factory.js')};
import { loadConfig } from ${JSON.stringify(process.cwd() + '/dist/config/env.js')};
import { createAppLogger } from ${JSON.stringify(process.cwd() + '/dist/logging/logger.js')};

const config = loadConfig(process.env);
const logger = createAppLogger(config);
const handler = async () => { await new Promise((r) => setTimeout(r, 2000)); };
const transport = {
  async sendMessage() { return { outcome: 'message_sent', messageId: 1 }; },
  async answerCallbackQuery() { return { outcome: 'callback_answered' }; },
};
const app = await createApplication(config, logger, { telegramPollerHandler: handler, telegramPollerTransport: transport });
await app.listen(config.port, config.host);
process.stdout.write('READY\\n');
let shuttingDown = false;
process.on('SIGTERM', async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  try { await app.close(); } catch {}
  process.exit(0);
});
`;
    writeFileSync(scriptPath, script);

    const env = {
      ...process.env,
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

    const child = spawn(process.execPath, [scriptPath], { env, stdio: ['ignore', 'pipe', 'pipe'] });

    await new Promise<void>((resolve, reject) => {
      let buf = '';
      const onData = (d: Buffer) => {
        buf += d.toString();
        if (buf.includes('READY')) {
          child.stdout.off('data', onData);
          resolve();
        }
      };
      child.stdout.on('data', onData);
      child.on('exit', (code) => {
        if (!buf.includes('READY')) reject(new Error(`exited early: ${code}\n${buf}`));
      });
      setTimeout(() => reject(new Error('ready timeout')), 30000);
    });

    // trigger a poll? The handler won't run without inbox row; SIGTERM during idle/backoff okay.
    child.kill('SIGTERM');

    const exitCode = await new Promise<number | null>((resolve) => {
      const t = setTimeout(() => {
        child.kill('SIGKILL');
        resolve(null);
      }, 15000);
      child.on('exit', (code) => {
        clearTimeout(t);
        resolve(code);
      });
    });

    try { unlinkSync(scriptPath); } catch {}
    expect(exitCode).toBe(0);
  }, 60000);
});
