import { describe, expect, it } from 'vitest';

import {
  COMPANY_LOGO_URL_MAX_LENGTH,
  EMPTY_COMPANY_LOGO_POLICY,
  parseCompanyLogoAllowedHosts,
  sanitizeCompanyLogoUrl,
  validateCompanyLogoUrl,
  type CompanyLogoPolicy,
} from './company-logo-url.js';

const POLICY: CompanyLogoPolicy = {
  allowedHosts: ['cdn.example.test'],
  isProduction: true,
};

const DEV_POLICY: CompanyLogoPolicy = {
  allowedHosts: ['cdn.example.test'],
  isProduction: false,
};

describe('COMPANY_LOGO_ALLOWED_HOSTS parsing', () => {
  it('treats missing/empty input as an empty fail-closed allowlist', () => {
    expect(parseCompanyLogoAllowedHosts('')).toEqual({ ok: true, value: [] });
    expect(parseCompanyLogoAllowedHosts('   ')).toEqual({ ok: true, value: [] });
  });

  it('normalizes case, trims entries and removes duplicates', () => {
    expect(
      parseCompanyLogoAllowedHosts(' CDN.Example.Test , cdn.example.test, media.example.test '),
    ).toEqual({
      ok: true,
      value: ['cdn.example.test', 'media.example.test'],
    });
  });

  it.each([
    '*',
    '*.example.test',
    'https://cdn.example.test',
    'cdn.example.test/path',
    'cdn.example.test:8443',
    'user@cdn.example.test',
    '.example.test',
    'cdn.example.test,',
    'cdn..example.test',
    'cdn example.test',
  ])('rejects invalid allowlist entry %s', (raw) => {
    expect(parseCompanyLogoAllowedHosts(raw).ok).toBe(false);
  });
});

describe('company logo URL validation', () => {
  it('accepts an approved https URL and normalizes host case', () => {
    expect(validateCompanyLogoUrl('https://CDN.Example.Test/logo.png', POLICY)).toEqual({
      ok: true,
      value: 'https://cdn.example.test/logo.png',
    });
  });

  it('accepts missing/null values', () => {
    expect(validateCompanyLogoUrl(null, POLICY)).toEqual({ ok: true, value: null });
    expect(validateCompanyLogoUrl(null, EMPTY_COMPANY_LOGO_POLICY)).toEqual({
      ok: true,
      value: null,
    });
  });

  it('rejects http in production and allows allowlisted http outside production', () => {
    expect(validateCompanyLogoUrl('http://cdn.example.test/logo.png', POLICY).ok).toBe(false);
    expect(validateCompanyLogoUrl('http://cdn.example.test/logo.png', DEV_POLICY)).toEqual({
      ok: true,
      value: 'http://cdn.example.test/logo.png',
    });
  });

  it('fails closed with an empty allowlist even for https URLs', () => {
    expect(validateCompanyLogoUrl('https://cdn.example.test/logo.png', EMPTY_COMPANY_LOGO_POLICY).ok).toBe(
      false,
    );
  });

  it.each([
    'https://unknown.example.test/logo.png',
    'https://sub.cdn.example.test/logo.png',
    'https://cdn.example.test.evil.test/logo.png',
  ])('rejects unapproved or subdomain host %s', (value) => {
    expect(validateCompanyLogoUrl(value, POLICY).ok).toBe(false);
  });

  it.each([
    'javascript:alert(1)',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'file:///etc/passwd',
    'blob:https://cdn.example.test/abc',
    'ftp://cdn.example.test/logo.png',
  ])('rejects prohibited scheme %s', (value) => {
    expect(validateCompanyLogoUrl(value, POLICY).ok).toBe(false);
  });

  it('rejects protocol-relative, credentials, malformed, port, empty and oversized input', () => {
    expect(validateCompanyLogoUrl('//cdn.example.test/logo.png', POLICY).ok).toBe(false);
    expect(validateCompanyLogoUrl('https://user:pass@cdn.example.test/logo.png', POLICY).ok).toBe(false);
    expect(validateCompanyLogoUrl('https://user@cdn.example.test/logo.png', POLICY).ok).toBe(false);
    expect(validateCompanyLogoUrl('not a url', POLICY).ok).toBe(false);
    expect(validateCompanyLogoUrl('https://cdn.example.test:8443/logo.png', POLICY).ok).toBe(false);
    expect(validateCompanyLogoUrl('', POLICY).ok).toBe(false);
    expect(validateCompanyLogoUrl('   ', POLICY).ok).toBe(false);
    expect(
      validateCompanyLogoUrl(
        `https://cdn.example.test/${'a'.repeat(COMPANY_LOGO_URL_MAX_LENGTH)}`,
        POLICY,
      ).ok,
    ).toBe(false);
    expect(validateCompanyLogoUrl(' https://cdn.example.test/logo.png ', POLICY).ok).toBe(false);
    expect(validateCompanyLogoUrl('https://cdn.example.test\\@evil.test/x.png', POLICY).ok).toBe(false);
    expect(validateCompanyLogoUrl(123, POLICY).ok).toBe(false);
  });

  it('projects stored unsafe values to null without throwing', () => {
    expect(sanitizeCompanyLogoUrl('javascript:alert(1)', POLICY)).toBeNull();
    expect(sanitizeCompanyLogoUrl('https://unknown.example.test/logo.png', POLICY)).toBeNull();
    expect(sanitizeCompanyLogoUrl('https://cdn.example.test/logo.png', POLICY)).toBe(
      'https://cdn.example.test/logo.png',
    );
    expect(sanitizeCompanyLogoUrl(null, POLICY)).toBeNull();
    expect(sanitizeCompanyLogoUrl(undefined, POLICY)).toBeNull();
  });
});
