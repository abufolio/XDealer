/**
 * Verify the production Nginx health check on a disposable local Docker
 * topology.
 *
 * The probe must work when the TLS certificate does not cover 127.0.0.1, must
 * stay bound to container loopback, and must fail when the API upstream is
 * unavailable. Temporary certificates are generated for this test only. No
 * production infrastructure, real secret or external provider is used.
 *
 * Run: `node scripts/verify-production-nginx-health.mjs`.
 */

import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { PLACEHOLDER_ENV } from './production-compose-policy.mjs';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const composeFile = path.join(repoRoot, 'docker', 'production', 'docker-compose.yml');
const nginxConfig = path.join(repoRoot, 'docker', 'production', 'nginx', 'default.conf');
const nodeImage = process.env.NODE_IMAGE ?? 'node:24.24.0-alpine';
const HEALTH_ALIAS = 'xdealer-nginx-health-probe';

const failures = [];

function fail(message) {
  failures.push(message);
}

function pass(message) {
  console.log(`PASS  ${message}`);
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function run(command, args, options = {}) {
  const { stdout, stderr } = await execFileAsync(command, args, {
    maxBuffer: 20 * 1024 * 1024,
    ...options,
  });
  return { code: 0, stdout, stderr };
}

async function runAllowFailure(command, args, options = {}) {
  try {
    return await run(command, args, options);
  } catch (error) {
    return {
      code: typeof error?.code === 'number' ? error.code : 1,
      stdout: typeof error?.stdout === 'string' ? error.stdout : '',
      stderr: typeof error?.stderr === 'string' ? error.stderr : String(error?.message ?? error),
    };
  }
}

async function loadComposeConfig(envFile) {
  const { stdout } = await run(
    'docker',
    ['compose', '--env-file', envFile, '-f', composeFile, 'config', '--format', 'json'],
    { cwd: repoRoot },
  );
  return JSON.parse(stdout);
}

function shellQuote(value) {
  const text = String(value);
  if (/^[A-Za-z0-9_./:=@-]+$/.test(text)) {
    return text;
  }
  return `'${text.replaceAll("'", `'\"'\"'`)}'`;
}

function healthcheckCommand(test) {
  if (!Array.isArray(test) || test[0] !== 'CMD') {
    throw new Error('Nginx healthcheck must use Compose CMD form for this verification.');
  }
  return test.slice(1).map((entry) => shellQuote(entry)).join(' ');
}

async function main() {
  const tempDir = await mkdtemp(path.join(tmpdir(), 'xdealer-nginx-health-'));
  const suffix = `${process.pid}-${Date.now().toString(36)}`;
  const network = `xdealer-nginx-health-${suffix}`;
  const apiContainer = `xdealer-nginx-health-api-${suffix}`;
  const webContainer = `xdealer-nginx-health-web-${suffix}`;
  const nginxContainer = `xdealer-nginx-health-nginx-${suffix}`;
  const envFile = path.join(tempDir, 'placeholder.env');
  const certPath = path.join(tempDir, 'tls.crt');
  const keyPath = path.join(tempDir, 'tls.key');
  const upstreamPath = path.join(tempDir, 'upstream.mjs');

  let started = false;

  try {
    await writeFile(envFile, PLACEHOLDER_ENV, { encoding: 'utf8', mode: 0o600 });
    const config = await loadComposeConfig(envFile);
    const nginxImage = config?.services?.nginx?.image;
    const healthcheckTest = config?.services?.nginx?.healthcheck?.test;
    if (typeof nginxImage !== 'string' || nginxImage.length === 0) {
      throw new Error('Compose config has no nginx image.');
    }
    const healthcheck = healthcheckCommand(healthcheckTest);

    for (const [label, image] of [
      ['nginx', nginxImage],
      ['node', nodeImage],
    ]) {
      const inspect = await runAllowFailure('docker', ['image', 'inspect', image]);
      if (inspect.code !== 0) {
        throw new Error(`Required local ${label} image is not available: ${image}`);
      }
    }

    const openssl = await runAllowFailure('openssl', ['version']);
    if (openssl.code !== 0) {
      throw new Error('openssl is required to generate the temporary test certificate.');
    }

    await run('openssl', [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-days',
      '1',
      '-subj',
      '/CN=example.invalid',
    ]);

    await writeFile(
      upstreamPath,
      [
        "import http from 'node:http';",
        "const role = process.env.UPSTREAM_ROLE ?? 'unknown';",
        'http',
        '  .createServer((request, response) => {',
        "    response.writeHead(200, { 'content-type': 'application/json' });",
        '    response.end(JSON.stringify({ upstream: role, url: request.url }));',
        '  })',
        "  .listen(Number(process.env.PORT ?? '0'), '0.0.0.0');",
        '',
      ].join('\n'),
      { encoding: 'utf8', mode: 0o644 },
    );

    await run('docker', ['network', 'create', network]);
    started = true;
    await run('docker', [
      'run',
      '-d',
      '--name',
      apiContainer,
      '--network',
      network,
      '--network-alias',
      'api',
      '-e',
      'UPSTREAM_ROLE=api',
      '-e',
      'PORT=4000',
      '-v',
      `${upstreamPath}:/app/upstream.mjs:ro`,
      nodeImage,
      'node',
      '/app/upstream.mjs',
    ]);
    await run('docker', [
      'run',
      '-d',
      '--name',
      webContainer,
      '--network',
      network,
      '--network-alias',
      'web',
      '-e',
      'UPSTREAM_ROLE=web',
      '-e',
      'PORT=3000',
      '-v',
      `${upstreamPath}:/app/upstream.mjs:ro`,
      nodeImage,
      'node',
      '/app/upstream.mjs',
    ]);
    await run('docker', [
      'run',
      '-d',
      '--name',
      nginxContainer,
      '--network',
      network,
      '--network-alias',
      HEALTH_ALIAS,
      '--read-only',
      '--tmpfs',
      '/tmp',
      '--tmpfs',
      '/var/cache/nginx',
      '--tmpfs',
      '/var/run',
      '--health-cmd',
      healthcheck,
      '--health-interval',
      '1s',
      '--health-timeout',
      '2s',
      '--health-retries',
      '3',
      '--health-start-period',
      '1s',
      '--security-opt',
      'no-new-privileges:true',
      '--cap-drop',
      'ALL',
      '--cap-add',
      'NET_BIND_SERVICE',
      '--cap-add',
      'CHOWN',
      '--cap-add',
      'SETUID',
      '--cap-add',
      'SETGID',
      '--cap-add',
      'DAC_OVERRIDE',
      '-v',
      `${nginxConfig}:/etc/nginx/conf.d/default.conf:ro`,
      '-v',
      `${certPath}:/etc/nginx/ssl/tls.crt:ro`,
      '-v',
      `${keyPath}:/etc/nginx/ssl/tls.key:ro`,
      nginxImage,
    ]);

    const healthStatus = async () => {
      const result = await runAllowFailure('docker', [
        'inspect',
        '-f',
        '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}',
        nginxContainer,
      ]);
      return result.code === 0 ? result.stdout.trim() : 'inspect-failed';
    };

    let healthyStatus = 'none';
    const healthyDeadline = Date.now() + 15_000;
    while (Date.now() < healthyDeadline) {
      healthyStatus = await healthStatus();
      if (healthyStatus === 'healthy') {
        break;
      }
      await sleep(250);
    }
    if (healthyStatus !== 'healthy') {
      const logs = await runAllowFailure('docker', ['logs', nginxContainer]);
      throw new Error(
        `Docker health status did not become healthy with a non-matching TLS certificate (last status: ${healthyStatus}): ${logs.stderr.trim()}`.trim(),
      );
    }
    pass('Docker health status becomes healthy with a certificate that does not cover 127.0.0.1');

    const directTls = await runAllowFailure('docker', [
      'exec',
      nginxContainer,
      'wget',
      '-qO-',
      'https://127.0.0.1/api/v1/health',
    ]);
    if (directTls.code === 0) {
      fail('direct loopback HTTPS probe unexpectedly accepted the mismatched certificate');
    } else {
      pass('direct loopback HTTPS probe rejects the mismatched certificate as expected');
    }

    const crossContainer = await runAllowFailure('docker', [
      'exec',
      webContainer,
      'node',
      '-e',
      `fetch('http://${HEALTH_ALIAS}:8081/healthz').then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))`,
    ]);
    if (crossContainer.code === 0) {
      fail('loopback health listener is reachable from another container');
    } else {
      pass('loopback health listener is not reachable from another container');
    }

    await run('docker', ['stop', apiContainer]);
    let unhealthyStatus = 'healthy';
    const failedDeadline = Date.now() + 10_000;
    while (Date.now() < failedDeadline) {
      unhealthyStatus = await healthStatus();
      if (unhealthyStatus === 'unhealthy') {
        break;
      }
      await sleep(250);
    }
    if (unhealthyStatus !== 'unhealthy') {
      fail(`Docker health status did not become unhealthy after the API upstream stopped (last status: ${unhealthyStatus})`);
    } else {
      pass('Docker health status becomes unhealthy when the API upstream is unavailable');
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  } finally {
    if (started) {
      await runAllowFailure('docker', ['rm', '-f', nginxContainer, webContainer, apiContainer]);
      await runAllowFailure('docker', ['network', 'rm', network]);
    }
    await rm(tempDir, { recursive: true, force: true });
  }

  if (failures.length > 0) {
    console.error('Production Nginx health check validation FAILED:');
    for (const failure of failures) {
      console.error(`  - ${failure}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log('Production Nginx health check validation passed.');
}

await main();
