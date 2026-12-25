/**
 * Policy for the production Docker Compose stack.
 *
 * Every service must define a positive CPU limit and a positive memory limit
 * under `deploy.resources.limits`. This prevents one container from consuming
 * the whole host and destabilising the other services.
 *
 * The input is the parsed output of `docker compose config --format json`.
 */

export const REQUIRED_SERVICES = ['api', 'web', 'nginx'];

// Placeholder values only. These satisfy Compose interpolation; they are not
// real credentials, certificates or production configuration.
export const PLACEHOLDER_ENV = [
  'API_BASE_URL=https://example.invalid',
  'WEB_BASE_URL=https://example.invalid',
  'CORS_ORIGINS=https://example.invalid',
  'DATABASE_URL=postgresql://xdealer_test:placeholder@db.invalid:5432/xdealer?schema=public',
  'TRUSTED_PROXY_CIDRS=172.30.250.3/32',
  'API_NET_IPV4_SUBNET=172.30.250.0/24',
  'NGINX_API_IPV4_ADDRESS=172.30.250.3',
  'OTP_SECRET=placeholder-otp-secret-at-least-32-chars',
  'OTP_RATE_LIMIT_HMAC_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  'OTP_RATE_LIMIT_HMAC_KEY_VERSION=1',
  'OTP_DELIVERY_PROVIDER=devsms',
  'DEVSMS_API_TOKEN=placeholder-token',
  'DEVSMS_SERVICE_NAME=placeholder-service',
  'ACCESS_TOKEN_ISSUER=xdealer-api',
  'ACCESS_TOKEN_AUDIENCE=xdealer-web',
  'ACCESS_TOKEN_CLIENT_ID=xdealer-web',
  'ACCESS_TOKEN_SIGNING_KID=placeholder-kid',
  'ACCESS_TOKEN_SIGNING_KEY_HOST_PATH=/tmp/placeholder-key.pem',
  'ACCESS_TOKEN_KEYRING_HOST_PATH=/tmp/placeholder-keyring.json',
  'TLS_CERTIFICATE_PATH=/tmp/placeholder-cert.pem',
  'TLS_KEY_PATH=/tmp/placeholder-key.pem',
].join('\n');

const NGINX_HEALTHCHECK_URL = 'http://127.0.0.1:8081/healthz';

function isPositiveNumber(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0;
  }
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  return /^\d+(?:\.\d+)?$/.test(trimmed) && Number(trimmed) > 0;
}

function isPositiveMemory(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0;
  }
  if (typeof value !== 'string') {
    return false;
  }
  const match = /^(\d+(?:\.\d+)?)\s*(?:[kmgt]i?b?|b)?$/i.exec(value.trim());
  return match !== null && Number(match[1]) > 0;
}

function violation(rule, service, field, message) {
  return { rule, service, field, message };
}

function healthcheckCommand(service) {
  const test = service?.healthcheck?.test;
  if (Array.isArray(test)) {
    return test.map((entry) => String(entry)).join(' ');
  }
  return typeof test === 'string' ? test : '';
}

/**
 * Check every service for CPU and memory limits.
 * Missing limits, zero/negative values and unparseable values are violations.
 */
export function checkProductionCompose(config) {
  const violations = [];
  const services = config?.services;

  if (services === null || typeof services !== 'object' || Array.isArray(services)) {
    return {
      services: [],
      violations: [
        violation('compose-services-missing', '-', 'services', 'Compose config has no services object.'),
      ],
    };
  }

  for (const name of REQUIRED_SERVICES) {
    if (!(name in services)) {
      violations.push(
        violation(
          'compose-service-missing',
          name,
          'services',
          `Required production service "${name}" is missing.`,
        ),
      );
    }
  }

  for (const [name, service] of Object.entries(services)) {
    const limits = service?.deploy?.resources?.limits;

    if (limits === null || typeof limits !== 'object' || Array.isArray(limits)) {
      violations.push(
        violation(
          'compose-resource-limits-missing',
          name,
          'deploy.resources.limits',
          `${name} has no deploy.resources.limits block.`,
        ),
      );
      continue;
    }

    if (!isPositiveNumber(limits.cpus)) {
      violations.push(
        violation(
          'compose-cpu-limit-invalid',
          name,
          'cpus',
          `${name} must define a positive deploy.resources.limits.cpus value.`,
        ),
      );
    }

    if (!isPositiveMemory(limits.memory)) {
      violations.push(
        violation(
          'compose-memory-limit-invalid',
          name,
          'memory',
          `${name} must define a positive deploy.resources.limits.memory value.`,
        ),
      );
    }
  }

  if (services.nginx !== undefined) {
    const command = healthcheckCommand(services.nginx);
    if (command.length === 0) {
      violations.push(
        violation(
          'compose-nginx-healthcheck-missing',
          'nginx',
          'healthcheck.test',
          'nginx must define a healthcheck test command.',
        ),
      );
    } else if (
      command.includes('--no-check-certificate') ||
      /https:\/\/127\.0\.0\.1(?::\d+)?(?:\/|\s|$)/.test(command)
    ) {
      violations.push(
        violation(
          'compose-nginx-healthcheck-tls-loopback',
          'nginx',
          'healthcheck.test',
          'nginx healthcheck must not probe loopback HTTPS or bypass certificate checks.',
        ),
      );
    } else if (!command.split(/\s+/).includes(NGINX_HEALTHCHECK_URL)) {
      violations.push(
        violation(
          'compose-nginx-healthcheck-target-invalid',
          'nginx',
          'healthcheck.test',
          `nginx healthcheck must target ${NGINX_HEALTHCHECK_URL}.`,
        ),
      );
    }
  }

  return { services: Object.keys(services), violations };
}
