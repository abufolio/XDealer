/**
 * Validate CPU and memory limits in the production Compose stack.
 *
 * 1. Run the real `docker compose config --format json` with placeholder-only
 *    environment values in a temporary private file. No real secret is used.
 * 2. Assert every service has positive CPU and memory limits.
 * 3. Run negative policy cases for missing services and missing/invalid limits.
 *
 * Run: `pnpm test:compose`.
 */

import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  PLACEHOLDER_ENV,
  REQUIRED_SERVICES,
  checkProductionCompose,
} from './production-compose-policy.mjs';

const run = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const composeFile = path.join(repoRoot, 'docker', 'production', 'docker-compose.yml');

function serviceWithLimit(cpus, memory, extra = {}) {
  return { deploy: { resources: { limits: { cpus, memory } } }, ...extra };
}

const VALID_NGINX_HEALTHCHECK = {
  test: [
    'CMD',
    'wget',
    '-q',
    '-O',
    '/dev/null',
    'http://127.0.0.1:8081/healthz',
  ],
};

const VALID_BASE = {
  services: {
    api: serviceWithLimit('1.00', '512M'),
    web: serviceWithLimit('0.50', '512M'),
    nginx: serviceWithLimit('0.25', '128M', {
      healthcheck: VALID_NGINX_HEALTHCHECK,
    }),
  },
};

const NEGATIVE_CASES = [
  {
    name: 'missing service',
    config: {
      services: {
        api: VALID_BASE.services.api,
        web: VALID_BASE.services.web,
      },
    },
    expect: { rule: 'compose-service-missing', service: 'nginx' },
  },
  {
    name: 'missing limits block',
    config: {
      services: {
        ...VALID_BASE.services,
        nginx: { healthcheck: VALID_NGINX_HEALTHCHECK },
      },
    },
    expect: { rule: 'compose-resource-limits-missing', service: 'nginx' },
  },
  {
    name: 'missing cpu limit',
    config: {
      services: {
        ...VALID_BASE.services,
        api: serviceWithLimit(undefined, '512M'),
      },
    },
    expect: { rule: 'compose-cpu-limit-invalid', service: 'api' },
  },
  {
    name: 'missing memory limit',
    config: {
      services: {
        ...VALID_BASE.services,
        web: serviceWithLimit('0.50', undefined),
      },
    },
    expect: { rule: 'compose-memory-limit-invalid', service: 'web' },
  },
  {
    name: 'zero cpu limit',
    config: {
      services: {
        ...VALID_BASE.services,
        api: serviceWithLimit('0', '512M'),
      },
    },
    expect: { rule: 'compose-cpu-limit-invalid', service: 'api' },
  },
  {
    name: 'invalid memory value',
    config: {
      services: {
        ...VALID_BASE.services,
        nginx: serviceWithLimit('0.25', 'not-a-size', {
          healthcheck: VALID_NGINX_HEALTHCHECK,
        }),
      },
    },
    expect: { rule: 'compose-memory-limit-invalid', service: 'nginx' },
  },
  {
    name: 'missing nginx healthcheck',
    config: {
      services: {
        ...VALID_BASE.services,
        nginx: serviceWithLimit('0.25', '128M'),
      },
    },
    expect: { rule: 'compose-nginx-healthcheck-missing', service: 'nginx' },
  },
  {
    name: 'nginx healthcheck uses loopback TLS and certificate bypass',
    config: {
      services: {
        ...VALID_BASE.services,
        nginx: serviceWithLimit('0.25', '128M', {
          healthcheck: {
            test: [
              'CMD',
              'wget',
              '--no-check-certificate',
              '-qO-',
              'https://127.0.0.1/api/v1/health',
            ],
          },
        }),
      },
    },
    expect: { rule: 'compose-nginx-healthcheck-tls-loopback', service: 'nginx' },
  },
  {
    name: 'nginx healthcheck targets wrong path',
    config: {
      services: {
        ...VALID_BASE.services,
        nginx: serviceWithLimit('0.25', '128M', {
          healthcheck: {
            test: [
              'CMD',
              'wget',
              '-q',
              '-O',
              '/dev/null',
              'http://127.0.0.1:8081/ready',
            ],
          },
        }),
      },
    },
    expect: { rule: 'compose-nginx-healthcheck-target-invalid', service: 'nginx' },
  },
];

function hasExpectedViolation(violations, expected) {
  return violations.some(
    (entry) =>
      entry.rule === expected.rule && entry.service === expected.service,
  );
}

async function validateRealComposeConfig() {
  const tempDir = await mkdtemp(path.join(tmpdir(), 'xdealer-compose-'));
  const envFile = path.join(tempDir, 'placeholder.env');
  const failures = [];

  try {
    await writeFile(envFile, PLACEHOLDER_ENV, { encoding: 'utf8', mode: 0o600 });
    const { stdout } = await run(
      'docker',
      [
        'compose',
        '--env-file',
        envFile,
        '-f',
        composeFile,
        'config',
        '--format',
        'json',
      ],
      { cwd: repoRoot, maxBuffer: 20 * 1024 * 1024 },
    );
    const config = JSON.parse(stdout);
    const { services, violations } = checkProductionCompose(config);

    for (const name of REQUIRED_SERVICES) {
      if (!services.includes(name)) {
        failures.push(`required service missing: ${name}`);
      }
    }

    for (const entry of violations) {
      failures.push(`[${entry.rule}] ${entry.message}`);
    }

    if (violations.length === 0) {
      const summary = services
        .map((name) => {
          const limits = config.services[name].deploy.resources.limits;
          return `${name}(cpus=${limits.cpus}, memory=${limits.memory})`;
        })
        .join(', ');
      console.log(`PASS  production compose limits: ${summary}`);
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    failures.push(`could not validate production compose config: ${detail}`);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }

  return failures;
}

async function main() {
  const failures = await validateRealComposeConfig();

  // Positive baseline policy check, used as the reference for the negatives.
  const baseResult = checkProductionCompose(VALID_BASE);
  if (baseResult.violations.length > 0) {
    failures.push('valid compose fixture unexpectedly produced violations');
  } else {
    console.log('PASS  policy baseline: all services have CPU and memory limits');
  }

  for (const testCase of NEGATIVE_CASES) {
    const { violations } = checkProductionCompose(testCase.config);
    if (hasExpectedViolation(violations, testCase.expect)) {
      console.log(`PASS  ${testCase.name}: ${testCase.expect.rule}`);
    } else {
      failures.push(
        `${testCase.name}: expected ${testCase.expect.rule} for ${testCase.expect.service}`,
      );
    }
  }

  if (failures.length > 0) {
    console.error('Production compose validation FAILED:');
    for (const failure of failures) {
      console.error(`  - ${failure}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log(
    `Production compose validation passed: real stack plus ${NEGATIVE_CASES.length} negative cases.`,
  );
}

await main();
