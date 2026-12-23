import 'reflect-metadata';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApplication } from '../app.factory.js';
import { loadConfig } from '../config/env.js';
import { createAppLogger } from '../logging/logger.js';
import {
  canonicalizeClientIp,
  createTrustProxyFunction,
  isTrustedPeer,
  normalizeIp,
} from './trusted-proxy.js';

describe('trusted-proxy helpers', () => {
  it('normalizes IPv4-mapped IPv6 to IPv4', () => {
    expect(normalizeIp('::ffff:192.0.2.1')).toBe('192.0.2.1');
  });

  it('canonicalizes equivalent IPv6 forms identically', () => {
    expect(canonicalizeClientIp('2001:DB8::1')).toBe('2001:db8::1');
    expect(canonicalizeClientIp('2001:db8:0:0:0:0:0:1')).toBe('2001:db8::1');
  });

  it('rejects malformed, padded, and zone-scoped client IPs', () => {
    expect(canonicalizeClientIp(undefined)).toBeNull();
    expect(canonicalizeClientIp('')).toBeNull();
    expect(canonicalizeClientIp(' 1.2.3.4')).toBeNull();
    expect(canonicalizeClientIp('1.2.3.4 ')).toBeNull();
    expect(canonicalizeClientIp('1.2.3.4%eth0')).toBeNull();
    expect(canonicalizeClientIp('not-an-ip')).toBeNull();
  });

  it('trusts an exact peer address', () => {
    expect(isTrustedPeer('10.0.0.2', ['10.0.0.2'])).toBe(true);
    expect(isTrustedPeer('10.0.0.3', ['10.0.0.2'])).toBe(false);
  });

  it('trusts a CIDR range and normalizes mapped peers', () => {
    expect(isTrustedPeer('10.0.0.5', ['10.0.0.0/24'])).toBe(true);
    expect(isTrustedPeer('::ffff:10.0.0.5', ['10.0.0.0/24'])).toBe(true);
  });

  it('never trusts an empty allowlist', () => {
    expect(isTrustedPeer('10.0.0.2', [])).toBe(false);
  });

  it('only trusts the socket peer position', () => {
    const trust = createTrustProxyFunction(['10.0.0.2']);
    expect(trust('10.0.0.2', 0)).toBe(true);
    expect(trust('10.0.0.2', 1)).toBe(false);
    expect(trust('1.2.3.4', 0)).toBe(false);
  });
});

describe('trusted proxy application behavior', () => {
  const baseEnv = {
    NODE_ENV: 'development',
    PORT: '4000',
    API_BASE_URL: 'http://localhost:4000',
    WEB_BASE_URL: 'http://localhost:3000',
    CORS_ORIGINS: 'http://localhost:3000',
    DATABASE_URL: 'postgresql://xdealer:dev-password@localhost:5432/xdealer?schema=public',
  };

  let trustedApp: Awaited<ReturnType<typeof createApplication>>;
  let untrustedApp: Awaited<ReturnType<typeof createApplication>>;
  let trustedBase = '';
  let untrustedBase = '';

  beforeAll(async () => {
    process.env.XDEALER_PROXY_PROBE = '1';

    const trustedConfig = loadConfig({ ...baseEnv, TRUSTED_PROXY_CIDRS: '127.0.0.1' });
    const trustedLogger = createAppLogger({ ...trustedConfig, logLevel: 'silent' });
    trustedApp = await createApplication(trustedConfig, trustedLogger);
    await trustedApp.listen(0, '127.0.0.1');
    const trustedAddress = trustedApp.getHttpServer().address();
    if (typeof trustedAddress !== 'object' || trustedAddress === null) {
      throw new Error('expected a bound TCP address');
    }
    trustedBase = `http://127.0.0.1:${trustedAddress.port}`;

    const untrustedConfig = loadConfig({ ...baseEnv });
    const untrustedLogger = createAppLogger({ ...untrustedConfig, logLevel: 'silent' });
    untrustedApp = await createApplication(untrustedConfig, untrustedLogger);
    await untrustedApp.listen(0, '127.0.0.1');
    const untrustedAddress = untrustedApp.getHttpServer().address();
    if (typeof untrustedAddress !== 'object' || untrustedAddress === null) {
      throw new Error('expected a bound TCP address');
    }
    untrustedBase = `http://127.0.0.1:${untrustedAddress.port}`;
  });

  afterAll(async () => {
    await trustedApp?.close();
    await untrustedApp?.close();
    delete process.env.XDEALER_PROXY_PROBE;
  });

  it('uses the forwarded client IP when the socket peer is trusted', async () => {
    const response = await fetch(`${trustedBase}/proxy-probe`, {
      headers: { 'X-Forwarded-For': '203.0.113.9' },
    });
    const body = (await response.json()) as { reqIp: string | null };
    expect(body.reqIp).toBe('203.0.113.9');
  });

  it('ignores a forged forwarded header when the socket peer is untrusted', async () => {
    const response = await fetch(`${untrustedBase}/proxy-probe`, {
      headers: { 'X-Forwarded-For': '203.0.113.9' },
    });
    const body = (await response.json()) as { reqIp: string | null };
    expect(body.reqIp).toBe('127.0.0.1');
  });
});
