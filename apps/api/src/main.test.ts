/**
 * Startup wiring of `main.ts`.
 *
 * The entry point runs its bootstrap at import time, so this test reads the
 * source instead of importing it. It guards three properties that a config
 * regression could break silently:
 *
 * 1. No address is hard-coded; the listen address comes from the config.
 * 2. The environment is validated before the server listens, so a bad value
 *    stops startup instead of binding a port.
 * 3. The startup error prints the value-free message only.
 *
 * Comments are removed before the checks, so an explanatory address in a
 * comment is not mistaken for a hard-coded one. The schema behavior (default,
 * accepted and rejected values) is covered in `config/env.test.ts`.
 */

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const raw = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
const source = raw
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');

describe('main.ts listen address', () => {
  it('does not hard-code an IPv4 address', () => {
    expect(source).not.toMatch(/\b\d{1,3}(?:\.\d{1,3}){3}\b/);
  });

  it('does not hard-code an address literal', () => {
    expect(source).not.toMatch(/'[^']*::[^']*'/);
  });

  it('does not define a HOST constant', () => {
    expect(source).not.toMatch(/\bHOST\b\s*=/);
  });

  it('listens on the validated host and port', () => {
    expect(source).toContain('app.listen(config.port, config.host)');
  });

  it('validates the environment before the server listens', () => {
    const validated = source.indexOf('loadConfig(process.env)');
    const listening = source.indexOf('app.listen(');

    expect(validated).toBeGreaterThan(-1);
    expect(listening).toBeGreaterThan(-1);
    expect(validated).toBeLessThan(listening);
  });

  it('creates the application only after validation', () => {
    const validated = source.indexOf('loadConfig(process.env)');
    const created = source.indexOf('createApplication(');

    expect(created).toBeGreaterThan(validated);
  });

  it('exits with a value-free config error', () => {
    expect(source).toContain('error instanceof ConfigValidationError');
    expect(source).toContain('console.error(error.message)');
    expect(source).toContain('process.exit(1)');
  });
});
