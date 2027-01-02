import { describe, expect, it } from 'vitest';

import {
  ConfigValidationError,
  DEFAULT_DATABASE_POOL_SIZE,
  DEFAULT_LOG_LEVEL,
  loadConfig,
  validateConfig,
} from './env.js';
import { redactValue } from '../logging/redaction.js';

/** Minimal valid environment. Tests override single keys from here. */
function validEnv(): Record<string, string> {
  return {
    NODE_ENV: 'development',
    PORT: '4000',
    API_BASE_URL: 'http://localhost:4000',
    WEB_BASE_URL: 'http://localhost:3000',
    CORS_ORIGINS: 'http://localhost:3000',
    DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
  };
}

function withEnv(overrides: Record<string, string | undefined>): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...validEnv() };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete env[key];
    } else {
      env[key] = value;
    }
  }
  return env;
}

function expectIssues(env: Record<string, string | undefined>): ConfigValidationError {
  try {
    validateConfig(env);
  } catch (error) {
    if (error instanceof ConfigValidationError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected a ConfigValidationError');
}

function issueKeys(error: ConfigValidationError): string[] {
  return error.issues.map((issue) => issue.key);
}

describe('valid configuration', () => {
  it('maps a complete environment to a typed config', () => {
    const config = validateConfig(validEnv());

    expect(config.nodeEnv).toBe('development');
    expect(config.isProduction).toBe(false);
    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe(4000);
    expect(config.apiBaseUrl).toBe('http://localhost:4000');
    expect(config.webBaseUrl).toBe('http://localhost:3000');
    expect(config.corsOrigins).toEqual(['http://localhost:3000']);
    expect(config.companyLogoAllowedHosts).toEqual([]);
    expect(config.database.url).toBe(
      'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
    );
    expect(config.database.shadowUrl).toBeUndefined();
    expect(config.database.poolSize).toBe(DEFAULT_DATABASE_POOL_SIZE);
    expect(config.logLevel).toBe(DEFAULT_LOG_LEVEL);
  });

  it('accepts a comma separated origin list and removes duplicates', () => {
    const config = validateConfig(
      withEnv({ CORS_ORIGINS: 'http://localhost:3000, http://localhost:3000 ,http://localhost:4000' }),
    );

    expect(config.corsOrigins).toEqual(['http://localhost:3000', 'http://localhost:4000']);
  });

  it('parses and normalizes COMPANY_LOGO_ALLOWED_HOSTS', () => {
    const config = validateConfig(
      withEnv({ COMPANY_LOGO_ALLOWED_HOSTS: 'CDN.Example.Test, media.example.test' }),
    );

    expect(config.companyLogoAllowedHosts).toEqual([
      'cdn.example.test',
      'media.example.test',
    ]);
  });

  it('treats missing or empty COMPANY_LOGO_ALLOWED_HOSTS as an empty allowlist', () => {
    expect(validateConfig(withEnv({})).companyLogoAllowedHosts).toEqual([]);
    expect(validateConfig(withEnv({ COMPANY_LOGO_ALLOWED_HOSTS: '' })).companyLogoAllowedHosts).toEqual([]);
    expect(
      validateConfig(withEnv({ COMPANY_LOGO_ALLOWED_HOSTS: '   ' })).companyLogoAllowedHosts,
    ).toEqual([]);
  });

  it.each(['*', '*.example.test', 'https://cdn.example.test', 'cdn.example.test/path', 'cdn.example.test,']) (
    'rejects invalid COMPANY_LOGO_ALLOWED_HOSTS value %s',
    (raw) => {
      const error = expectIssues(withEnv({ COMPANY_LOGO_ALLOWED_HOSTS: raw }));

      expect(issueKeys(error)).toEqual(['COMPANY_LOGO_ALLOWED_HOSTS']);
    },
  );

  it('accepts a distinct shadow database URL', () => {
    const config = validateConfig(
      withEnv({
        SHADOW_DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer_shadow?schema=public',
      }),
    );

    expect(config.database.shadowUrl).toBe(
      'postgresql://xdealer:dev-password@localhost:5432/xdealer_shadow?schema=public',
    );
  });
});

describe('required variables', () => {
  const requiredKeys = [
    'NODE_ENV',
    'PORT',
    'API_BASE_URL',
    'WEB_BASE_URL',
    'CORS_ORIGINS',
    'DATABASE_URL',
  ];

  for (const key of requiredKeys) {
    it(`fails when ${key} is missing`, () => {
      const error = expectIssues(withEnv({ [key]: undefined }));

      expect(issueKeys(error)).toContain(key);
      expect(error.message).toContain(`${key}: is required but not set`);
    });
  }

  it('fails when a required value is an empty string', () => {
    for (const key of requiredKeys) {
      const error = expectIssues(withEnv({ [key]: '' }));
      expect(issueKeys(error)).toContain(key);
    }
  });

  it('reports every failing variable in one error', () => {
    const error = expectIssues(withEnv({ PORT: undefined, NODE_ENV: 'staging' }));

    expect(issueKeys(error)).toEqual(expect.arrayContaining(['PORT', 'NODE_ENV']));
  });
});

describe('HOST binding address', () => {
  it('defaults to loopback when HOST is not set', () => {
    const config = validateConfig(withEnv({ HOST: undefined }));

    expect(config.host).toBe('127.0.0.1');
  });

  it('keeps an explicit loopback address', () => {
    expect(validateConfig(withEnv({ HOST: '127.0.0.1' })).host).toBe('127.0.0.1');
  });

  it('accepts the container wildcard address', () => {
    expect(validateConfig(withEnv({ HOST: '0.0.0.0' })).host).toBe('0.0.0.0');
  });

  it('accepts another IPv4 literal', () => {
    expect(validateConfig(withEnv({ HOST: '192.168.1.10' })).host).toBe('192.168.1.10');
  });

  it('accepts IPv6 literals', () => {
    // A zone index is part of an IPv6 address on a link-local interface.
    for (const raw of ['::', '::1', '0:0:0:0:0:0:0:1', 'fe80::1%eth0']) {
      expect(validateConfig(withEnv({ HOST: raw })).host).toBe(raw);
    }
  });

  it('reports only HOST when the address is a hostname', () => {
    const error = expectIssues(withEnv({ PORT: '4000', HOST: 'localhost' }));

    expect(issueKeys(error)).toEqual(['HOST']);
  });

  it('rejects a hostname', () => {
    for (const raw of ['localhost', 'api', 'api.xdealer.uz', 'example.com']) {
      const error = expectIssues(withEnv({ HOST: raw }));

      expect(issueKeys(error)).toContain('HOST');
      expect(error.issues[0]?.reason).toBe(
        'must be an IPv4 or IPv6 address literal, not a hostname',
      );
    }
  });

  it('rejects a malformed address', () => {
    for (const raw of ['256.0.0.1', '127.0.0', '0.0.0.0.0', '::gg', '127.0.0.1:4000']) {
      expect(issueKeys(expectIssues(withEnv({ HOST: raw })))).toContain('HOST');
    }
  });

  it('rejects whitespace around the address', () => {
    for (const raw of [' 127.0.0.1', '127.0.0.1 ', '127.0.0.1\t']) {
      expect(issueKeys(expectIssues(withEnv({ HOST: raw })))).toContain('HOST');
    }
  });

  it('rejects a URL instead of an address', () => {
    expect(issueKeys(expectIssues(withEnv({ HOST: 'http://127.0.0.1' })))).toContain('HOST');
  });

  it('rejects an empty HOST instead of falling back to the default', () => {
    const error = expectIssues(withEnv({ HOST: '' }));

    expect(issueKeys(error)).toEqual(['HOST']);
    expect(error.issues[0]?.reason).toBe('must not be empty when set');
  });

  it('keeps HOST in the validated runtime config', () => {
    const config = validateConfig(withEnv({ HOST: '0.0.0.0' }));

    expect(config).toHaveProperty('host', '0.0.0.0');
  });

  it('never echoes the HOST value in the error message', () => {
    const marker = 'marker-host-secret';
    const error = expectIssues(withEnv({ HOST: `${marker}.example` }));

    expect(error.message).toContain('HOST');
    expect(error.message).not.toContain(marker);
  });

  it('reports HOST together with the other failing keys', () => {
    const error = expectIssues(withEnv({ HOST: 'localhost', PORT: undefined }));

    expect(issueKeys(error)).toEqual(expect.arrayContaining(['HOST', 'PORT']));
  });
});

describe('PORT format', () => {
  const malformed = ['4000abc', '4000.5', '   4000', '4000 ', '0x0fa0', '-4000', 'four thousand', '04000'];

  for (const raw of malformed) {
    it(`rejects ${JSON.stringify(raw)}`, () => {
      const error = expectIssues(withEnv({ PORT: raw }));

      expect(issueKeys(error)).toContain('PORT');
      expect(error.issues[0]?.reason).toBe('must be a plain integer between 1 and 65535');
    });
  }

  it('rejects an empty PORT value', () => {
    const error = expectIssues(withEnv({ PORT: '' }));

    expect(issueKeys(error)).toContain('PORT');
    expect(error.issues[0]?.reason).toBe('must not be empty');
  });
});

describe('PORT range', () => {
  for (const raw of ['0', '65536', '99999999999999999999']) {
    it(`rejects ${raw}`, () => {
      const error = expectIssues(withEnv({ PORT: raw }));

      expect(issueKeys(error)).toContain('PORT');
    });
  }

  it('accepts the range edges', () => {
    expect(validateConfig(withEnv({ PORT: '1' })).port).toBe(1);
    expect(validateConfig(withEnv({ PORT: '65535' })).port).toBe(65535);
  });
});

describe('optional variables and defaults', () => {
  it('uses the documented defaults when optional values are absent', () => {
    const config = validateConfig(validEnv());

    expect(config.database.poolSize).toBe(10);
    expect(config.logLevel).toBe('info');
    expect(config.database.shadowUrl).toBeUndefined();
  });

  it('keeps explicit optional values', () => {
    const config = validateConfig(withEnv({ DATABASE_POOL_SIZE: '25', LOG_LEVEL: 'debug' }));

    expect(config.database.poolSize).toBe(25);
    expect(config.logLevel).toBe('debug');
  });

  it('rejects an unknown log level', () => {
    expect(issueKeys(expectIssues(withEnv({ LOG_LEVEL: 'verbose' })))).toContain('LOG_LEVEL');
  });

  it('rejects a bad pool size', () => {
    for (const raw of ['0', '10.5', 'many', '1001']) {
      expect(issueKeys(expectIssues(withEnv({ DATABASE_POOL_SIZE: raw })))).toContain(
        'DATABASE_POOL_SIZE',
      );
    }
  });

  it('rejects an empty optional value that is set', () => {
    const error = expectIssues(withEnv({ SHADOW_DATABASE_URL: '' }));

    expect(error.issues[0]?.reason).toBe('must not be empty when set');
  });

  it('rejects a shadow URL equal to the main URL', () => {
    const error = expectIssues(withEnv({ SHADOW_DATABASE_URL: validEnv()['DATABASE_URL'] }));

    expect(error.issues[0]).toEqual({
      key: 'SHADOW_DATABASE_URL',
      reason: 'must differ from DATABASE_URL',
    });
  });
});

describe('production validation', () => {
  function productionEnv(): Record<string, string> {
    return {
      NODE_ENV: 'production',
      PORT: '4000',
      API_BASE_URL: 'https://api.xdealer.uz',
      WEB_BASE_URL: 'https://xdealer.uz',
      CORS_ORIGINS: 'https://xdealer.uz',
      DATABASE_URL: 'postgresql://xdealer:prod-password@db.internal:5432/xdealer?schema=public',
      TRUSTED_PROXY_CIDRS: '10.0.0.2',
      OTP_SECRET: 'test-secret-abcdefghijklmnopqrstuvwxyz1234',
      OTP_RATE_LIMIT_HMAC_KEY: 'ychkX817TnZdQPEf1NNZpilvJB8hkYvFGfz9Hi6HksA',
      OTP_RATE_LIMIT_HMAC_KEY_VERSION: '1',
      OTP_DELIVERY_PROVIDER: 'devsms',
      DEVSMS_API_TOKEN: 'test-token',
      DEVSMS_SERVICE_NAME: 'XDealer',
    };
  }

  it('accepts a production environment over https', () => {
    const config = validateConfig(productionEnv());

    expect(config.isProduction).toBe(true);
    expect(config.nodeEnv).toBe('production');
  });

  it('rejects http base URLs in production', () => {
    const error = expectIssues({
      ...productionEnv(),
      API_BASE_URL: 'http://api.xdealer.uz',
      WEB_BASE_URL: 'http://xdealer.uz',
    });

    expect(issueKeys(error)).toEqual(expect.arrayContaining(['API_BASE_URL', 'WEB_BASE_URL']));
  });

  it('rejects http and wildcard origins in production', () => {
    expect(issueKeys(expectIssues({ ...productionEnv(), CORS_ORIGINS: 'http://xdealer.uz' }))).toContain(
      'CORS_ORIGINS',
    );
    expect(issueKeys(expectIssues({ ...productionEnv(), CORS_ORIGINS: '*' }))).toContain(
      'CORS_ORIGINS',
    );
  });

  it('rejects a loopback database in production', () => {
    const error = expectIssues({
      ...productionEnv(),
      DATABASE_URL: 'postgresql://xdealer:prod-password@localhost:5432/xdealer?schema=public',
    });

    expect(error.issues[0]).toEqual({
      key: 'DATABASE_URL',
      reason: 'must not point to a loopback host in production',
    });
  });

  it('still accepts http in development', () => {
    expect(validateConfig(validEnv()).isProduction).toBe(false);
  });
});

describe('secret redaction', () => {
  it('does not echo a database password in the error message', () => {
    const secret = 's3cr3t-pass';
    const error = expectIssues(
      withEnv({ DATABASE_URL: `mysql://xdealer:${secret}@db.internal:3306/xdealer` }),
    );

    expect(error.message).toContain('DATABASE_URL');
    expect(error.message).toContain('must use the postgresql or postgres scheme');
    expect(error.message).not.toContain(secret);
  });

  it('does not echo a malformed URL or the whole environment', () => {
    const error = expectIssues(
      withEnv({ API_BASE_URL: 'not-a-url-with-a-token', WEB_BASE_URL: 'ftp://files.example.com' }),
    );

    expect(error.message).not.toContain('not-a-url-with-a-token');
    expect(error.message).not.toContain('ftp://files.example.com');
    expect(error.message).not.toContain(validEnv()['DATABASE_URL'] ?? '');
  });

  it('lists only variable names and rules', () => {
    const error = expectIssues(withEnv({ PORT: '4000abc', NODE_ENV: 'staging' }));

    for (const issue of error.issues) {
      expect(Object.keys(issue).sort()).toEqual(['key', 'reason']);
    }
  });
});

describe('loadConfig', () => {
  it('returns the validated configuration from the process environment', () => {
    const saved = { ...process.env };
    try {
      Object.assign(process.env, validEnv());
      const config = loadConfig(process.env);

      expect(config.port).toBe(4000);
      expect(config.nodeEnv).toBe('development');
    } finally {
      for (const key of Object.keys(process.env)) {
        if (!(key in saved)) {
          delete process.env[key];
        }
      }
      Object.assign(process.env, saved);
    }
  });

  it('throws a ConfigValidationError instead of returning a partial config', () => {
    expectIssues(withEnv({ PORT: undefined }));
  });
});

describe('access-token issuer configuration', () => {
  it('accepts a non-URL issuer string', () => {
    const config = validateConfig(
      withEnv({
        ACCESS_TOKEN_ISSUER: 'xdealer-api',
        ACCESS_TOKEN_AUDIENCE: 'xdealer-api',
        ACCESS_TOKEN_CLIENT_ID: 'xdealer-web',
        ACCESS_TOKEN_SIGNING_KID: 'kid-1',
        ACCESS_TOKEN_SIGNING_KEY_FILE: '/tmp/private.pem',
        ACCESS_TOKEN_KEYRING_FILE: '/tmp/keyring.json',
      }),
    );
    expect(config.accessToken.issuer).toBe('xdealer-api');
  });

  it('rejects a whitespace-only issuer', () => {
    const error = expectIssues(
      withEnv({
        ACCESS_TOKEN_ISSUER: '   ',
        ACCESS_TOKEN_AUDIENCE: 'xdealer-api',
        ACCESS_TOKEN_CLIENT_ID: 'xdealer-web',
        ACCESS_TOKEN_SIGNING_KID: 'kid-1',
        ACCESS_TOKEN_SIGNING_KEY_FILE: '/tmp/private.pem',
        ACCESS_TOKEN_KEYRING_FILE: '/tmp/keyring.json',
      }),
    );
    expect(issueKeys(error)).toContain('ACCESS_TOKEN_ISSUER');
  });

  it('rejects a padded issuer', () => {
    const error = expectIssues(
      withEnv({
        ACCESS_TOKEN_ISSUER: ' xdealer-api',
        ACCESS_TOKEN_AUDIENCE: 'xdealer-api',
        ACCESS_TOKEN_CLIENT_ID: 'xdealer-web',
        ACCESS_TOKEN_SIGNING_KID: 'kid-1',
        ACCESS_TOKEN_SIGNING_KEY_FILE: '/tmp/private.pem',
        ACCESS_TOKEN_KEYRING_FILE: '/tmp/keyring.json',
      }),
    );
    expect(issueKeys(error)).toContain('ACCESS_TOKEN_ISSUER');
  });
});

describe('OTP configuration', () => {
  it('allows development without an OTP secret', () => {
    const config = validateConfig(validEnv());

    expect(config.otp.secrets).toEqual({});
  });

  it('validates a current OTP secret in development', () => {
    const config = validateConfig(
      withEnv({ OTP_SECRET: 'test-secret-abcdefghijklmnopqrstuvwxyz1234', OTP_KEY_VERSION: '1' }),
    );

    expect(config.otp.keyVersion).toBe(1);
    expect(config.otp.secrets[1]).toBe('test-secret-abcdefghijklmnopqrstuvwxyz1234');
  });

  it('rejects a missing current key version in development when OTP is configured', () => {
    const error = expectIssues(
      withEnv({ OTP_SECRETS: JSON.stringify({ 2: 'historical-secret-abcdefghijklmnopqrstuvwxyz1234' }) }),
    );

    expect(issueKeys(error)).toContain('OTP_SECRETS');
  });

  it('rejects mismatched OTP_SECRET and OTP_SECRETS values', () => {
    const error = expectIssues(
      withEnv({
        OTP_SECRET: 'test-secret-abcdefghijklmnopqrstuvwxyz1234',
        OTP_KEY_VERSION: '1',
        OTP_SECRETS: JSON.stringify({ 1: 'different-secret-abcdefghijklmnopqrstuvwxyz1234' }),
      }),
    );

    expect(issueKeys(error)).toContain('OTP_SECRET');
  });

  it('rejects malformed OTP_SECRETS JSON', () => {
    const error = expectIssues(withEnv({ OTP_SECRETS: '{not json' }));

    expect(issueKeys(error)).toContain('OTP_SECRETS');
  });

  it('accepts a valid historical key configuration', () => {
    const config = validateConfig(
      withEnv({
        OTP_KEY_VERSION: '2',
        OTP_SECRETS: JSON.stringify({
          1: 'old-secret-abcdefghijklmnopqrstuvwxyz12345',
          2: 'new-secret-abcdefghijklmnopqrstuvwxyz12345',
        }),
      }),
    );

    expect(config.otp.keyVersion).toBe(2);
    expect(config.otp.secrets[1]).toBeDefined();
    expect(config.otp.secrets[2]).toBeDefined();
  });

  it('requires an OTP secret in production', () => {
    const error = expectIssues({
      NODE_ENV: 'production',
      PORT: '4000',
      API_BASE_URL: 'https://api.xdealer.uz',
      WEB_BASE_URL: 'https://xdealer.uz',
      CORS_ORIGINS: 'https://xdealer.uz',
      DATABASE_URL: 'postgresql://xdealer:prod-password@db.internal:5432/xdealer?schema=public',
      TRUSTED_PROXY_CIDRS: '10.0.0.2',
    });

    expect(issueKeys(error)).toContain('OTP_SECRET');
  });

  it('accepts a production environment with a valid OTP secret', () => {
    const config = validateConfig({
      NODE_ENV: 'production',
      PORT: '4000',
      API_BASE_URL: 'https://api.xdealer.uz',
      WEB_BASE_URL: 'https://xdealer.uz',
      CORS_ORIGINS: 'https://xdealer.uz',
      DATABASE_URL: 'postgresql://xdealer:prod-password@db.internal:5432/xdealer?schema=public',
      TRUSTED_PROXY_CIDRS: '10.0.0.2',
      OTP_SECRET: 'test-secret-abcdefghijklmnopqrstuvwxyz1234',
      OTP_RATE_LIMIT_HMAC_KEY: 'ychkX817TnZdQPEf1NNZpilvJB8hkYvFGfz9Hi6HksA',
      OTP_RATE_LIMIT_HMAC_KEY_VERSION: '1',
      OTP_DELIVERY_PROVIDER: 'devsms',
      DEVSMS_API_TOKEN: 'test-token',
      DEVSMS_SERVICE_NAME: 'XDealer',
    });

    expect(config.isProduction).toBe(true);
    expect(config.otp.secrets[1]).toBeDefined();
  });
});

describe('OTP delivery and rate-limit production configuration', () => {
  function productionEnv(overrides: Record<string, string | undefined> = {}): Record<string, string> {
    const env: Record<string, string> = {
      NODE_ENV: 'production',
      PORT: '4000',
      API_BASE_URL: 'https://api.xdealer.uz',
      WEB_BASE_URL: 'https://xdealer.uz',
      CORS_ORIGINS: 'https://xdealer.uz',
      DATABASE_URL: 'postgresql://xdealer:prod-password@db.internal:5432/xdealer?schema=public',
      TRUSTED_PROXY_CIDRS: '10.0.0.2',
      OTP_SECRET: 'test-secret-abcdefghijklmnopqrstuvwxyz1234',
      OTP_RATE_LIMIT_HMAC_KEY: 'ychkX817TnZdQPEf1NNZpilvJB8hkYvFGfz9Hi6HksA',
      OTP_RATE_LIMIT_HMAC_KEY_VERSION: '1',
      OTP_DELIVERY_PROVIDER: 'devsms',
      DEVSMS_API_TOKEN: 'test-token',
      DEVSMS_SERVICE_NAME: 'XDealer',
    };
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) {
        delete env[key];
      } else {
        env[key] = value;
      }
    }
    return env;
  }

  it('rejects a fake delivery provider in production', () => {
    const error = expectIssues(productionEnv({ OTP_DELIVERY_PROVIDER: 'fake' }));
    expect(issueKeys(error)).toContain('OTP_DELIVERY_PROVIDER');
  });

  it('rejects a disabled delivery provider in production', () => {
    const error = expectIssues(productionEnv({ OTP_DELIVERY_PROVIDER: 'disabled' }));
    expect(issueKeys(error)).toContain('OTP_DELIVERY_PROVIDER');
  });

  it('rejects a missing DevSMS token in production', () => {
    const error = expectIssues(productionEnv({ DEVSMS_API_TOKEN: undefined }));
    expect(issueKeys(error)).toContain('DEVSMS_API_TOKEN');
  });

  it('rejects a missing DevSMS service name in production', () => {
    const error = expectIssues(productionEnv({ DEVSMS_SERVICE_NAME: undefined }));
    expect(issueKeys(error)).toContain('DEVSMS_SERVICE_NAME');
  });

  it('rejects an invalid delivery provider value', () => {
    const error = expectIssues(productionEnv({ OTP_DELIVERY_PROVIDER: 'sms' }));
    expect(issueKeys(error)).toContain('OTP_DELIVERY_PROVIDER');
  });

  it('accepts a valid DevSMS production configuration', () => {
    const config = validateConfig(productionEnv());
    expect(config.isProduction).toBe(true);
    expect(config.otpDelivery.provider).toBe('devsms');
    expect(config.otpDelivery.devsms.apiToken).toBe('test-token');
    expect(config.otpDelivery.devsms.serviceName).toBe('XDealer');
  });

  it('rejects memory rate limiting in production', () => {
    const error = expectIssues(productionEnv({ OTP_RATE_LIMIT_BACKEND: 'memory' }));
    expect(issueKeys(error)).toContain('OTP_RATE_LIMIT_BACKEND');
  });

  it('accepts auto rate limiting in production', () => {
    const config = validateConfig(productionEnv({ OTP_RATE_LIMIT_BACKEND: 'auto' }));
    expect(config.otpRateLimit.backend).toBe('auto');
  });

  it('accepts postgres rate limiting in production', () => {
    const config = validateConfig(productionEnv({ OTP_RATE_LIMIT_BACKEND: 'postgres' }));
    expect(config.otpRateLimit.backend).toBe('postgres');
  });

  it('rejects an invalid rate-limit backend value', () => {
    const error = expectIssues(productionEnv({ OTP_RATE_LIMIT_BACKEND: 'redis' }));
    expect(issueKeys(error)).toContain('OTP_RATE_LIMIT_BACKEND');
  });

  it('allows development to use memory without DevSMS settings', () => {
    const config = validateConfig(validEnv());
    expect(config.otpRateLimit.backend).toBe('auto');
    expect(config.otpDelivery.provider).toBe('disabled');
  });
});

describe('Telegram configuration', () => {
  const BOT_TOKEN = `123456789:${'A'.repeat(35)}`;
  const WEBHOOK_SECRET = 'synthetic_webhook-secret_123';

  it('is disabled by default without any Telegram credentials', () => {
    const config = validateConfig(validEnv());
    expect(config.telegram).toEqual({
      enabled: false,
      pollerEnabled: false,
      botToken: undefined,
      webhookSecret: undefined,
      liveTransportEnabled: false,
      ownerUserId: undefined,
    });
  });

  it('accepts explicit disabled mode and a complete enabled configuration', () => {
    expect(validateConfig(withEnv({ TELEGRAM_ENABLED: 'false' })).telegram.enabled).toBe(false);
    const config = validateConfig(
      withEnv({
        TELEGRAM_ENABLED: 'true',
        TELEGRAM_BOT_TOKEN: BOT_TOKEN,
        TELEGRAM_WEBHOOK_SECRET: WEBHOOK_SECRET,
      }),
    );
    expect(config.telegram).toEqual({
      enabled: true,
      pollerEnabled: false,
      botToken: BOT_TOKEN,
      webhookSecret: WEBHOOK_SECRET,
      liveTransportEnabled: false,
      ownerUserId: undefined,
    });
  });

  it('rejects invalid TELEGRAM_ENABLED values', () => {
    for (const raw of ['yes', '1', 'TRUE', 'enabled', '']) {
      const error = expectIssues(withEnv({ TELEGRAM_ENABLED: raw }));
      expect(issueKeys(error)).toContain('TELEGRAM_ENABLED');
      if (raw.length > 0) {
        expect(error.message).not.toContain(raw);
      }
    }
  });

  it('requires both credentials when enabled and rejects partial pairs when disabled', () => {
    const enabledMissing = expectIssues(withEnv({ TELEGRAM_ENABLED: 'true' }));
    expect(issueKeys(enabledMissing)).toEqual(
      expect.arrayContaining(['TELEGRAM_BOT_TOKEN', 'TELEGRAM_WEBHOOK_SECRET']),
    );
    const enabledOne = expectIssues(
      withEnv({ TELEGRAM_ENABLED: 'true', TELEGRAM_BOT_TOKEN: BOT_TOKEN }),
    );
    expect(issueKeys(enabledOne)).toContain('TELEGRAM_WEBHOOK_SECRET');
    expect(issueKeys(enabledOne)).not.toContain('TELEGRAM_BOT_TOKEN');

    const disabledBotOnly = expectIssues(withEnv({ TELEGRAM_BOT_TOKEN: BOT_TOKEN }));
    expect(issueKeys(disabledBotOnly)).toContain('TELEGRAM_WEBHOOK_SECRET');
    const disabledSecretOnly = expectIssues(withEnv({ TELEGRAM_WEBHOOK_SECRET: WEBHOOK_SECRET }));
    expect(issueKeys(disabledSecretOnly)).toContain('TELEGRAM_BOT_TOKEN');
  });

  it('validates bot token and webhook secret formats without echoing values', () => {
    const badTokens = [
      'not-a-token',
      '123456789:' + 'A'.repeat(34),
      '0' + BOT_TOKEN.slice(1),
      '123 456:' + 'A'.repeat(35),
      `123456789:${'A'.repeat(35)}x`,
      `123456789:${'A'.repeat(35)}!`,
    ];
    for (const token of badTokens) {
      const error = expectIssues(
        withEnv({
          TELEGRAM_ENABLED: 'true',
          TELEGRAM_BOT_TOKEN: token,
          TELEGRAM_WEBHOOK_SECRET: WEBHOOK_SECRET,
        }),
      );
      expect(issueKeys(error)).toContain('TELEGRAM_BOT_TOKEN');
      expect(error.message).not.toContain(token);
    }

    const badSecrets = [
      '',
      'bad secret',
      'bad,secret',
      'bad.secret',
      'a'.repeat(257),
      'секрет',
    ];
    for (const secret of badSecrets) {
      const error = expectIssues(
        withEnv({
          TELEGRAM_ENABLED: 'true',
          TELEGRAM_BOT_TOKEN: BOT_TOKEN,
          TELEGRAM_WEBHOOK_SECRET: secret,
        }),
      );
      expect(issueKeys(error)).toContain('TELEGRAM_WEBHOOK_SECRET');
      if (secret.length > 0) {
        expect(error.message).not.toContain(secret);
      }
    }
  });

  it('requires the bot token and webhook secret to differ', () => {
    const shared = 'same-synthetic-value';
    const error = expectIssues(
      withEnv({
        TELEGRAM_ENABLED: 'true',
        TELEGRAM_BOT_TOKEN: shared,
        TELEGRAM_WEBHOOK_SECRET: shared,
      }),
    );
    expect(error.issues).toContainEqual({
      key: 'TELEGRAM_WEBHOOK_SECRET',
      reason: 'must differ from TELEGRAM_BOT_TOKEN',
    });
    expect(error.message).not.toContain(shared);
  });

  it('keeps Telegram diagnostics value-free and redacts logger serialization', () => {
    const error = expectIssues(
      withEnv({
        TELEGRAM_ENABLED: 'true',
        TELEGRAM_BOT_TOKEN: 'bad-token-marker',
        TELEGRAM_WEBHOOK_SECRET: 'bad secret marker',
      }),
    );
    expect(error.message).not.toContain('bad-token-marker');
    expect(error.message).not.toContain('bad secret marker');
    for (const issue of error.issues) {
      expect(Object.keys(issue).sort()).toEqual(['key', 'reason']);
    }

    const config = validateConfig(
      withEnv({
        TELEGRAM_ENABLED: 'true',
        TELEGRAM_BOT_TOKEN: BOT_TOKEN,
        TELEGRAM_WEBHOOK_SECRET: WEBHOOK_SECRET,
      }),
    );
    const redacted = redactValue(config.telegram) as Record<string, unknown>;
    expect(redacted.botToken).toBe('[REDACTED]');
    expect(redacted.webhookSecret).toBe('[REDACTED]');
    expect(JSON.stringify(redacted)).not.toContain(BOT_TOKEN);
    expect(JSON.stringify(redacted)).not.toContain(WEBHOOK_SECRET);
  });
});
