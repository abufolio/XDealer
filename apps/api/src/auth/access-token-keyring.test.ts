import 'reflect-metadata';

import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { loadAccessTokenKeyring } from './access-token-keyring.js';

describe('access-token keyring', () => {
  it('loads a valid keyring', async () => {
    const pair = generateKeyPairSync('ed25519');
    const privatePem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
    const publicPem = pair.publicKey.export({ type: 'spki', format: 'pem' }) as string;
    const dir = await mkdtemp(join(tmpdir(), 'xdealer-keyring-'));
    const keyFile = join(dir, 'private.pem');
    const ringFile = join(dir, 'keyring.json');
    await writeFile(keyFile, privatePem, { mode: 0o600 });
    await writeFile(ringFile, JSON.stringify([{ kid: 'kid-1', publicKey: publicPem }]));
    const keyring = await loadAccessTokenKeyring(
      {
        issuer: 'https://api.example.test',
        audience: 'xdealer-api',
        clientId: 'xdealer-web',
        signingKid: 'kid-1',
        signingKeyFile: keyFile,
        keyringFile: ringFile,
      },
      false,
    );
    expect(keyring.configured).toBe(true);
    await rm(dir, { recursive: true, force: true });
  });

  it('rejects a private key readable by group or other on POSIX', async () => {
    const pair = generateKeyPairSync('ed25519');
    const privatePem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
    const publicPem = pair.publicKey.export({ type: 'spki', format: 'pem' }) as string;
    const dir = await mkdtemp(join(tmpdir(), 'xdealer-keyring-'));
    const keyFile = join(dir, 'private.pem');
    const ringFile = join(dir, 'keyring.json');
    await writeFile(keyFile, privatePem, { mode: 0o644 });
    await writeFile(ringFile, JSON.stringify([{ kid: 'kid-1', publicKey: publicPem }]));
    await expect(
      loadAccessTokenKeyring(
        {
          issuer: 'https://api.example.test',
          audience: 'xdealer-api',
          clientId: 'xdealer-web',
          signingKid: 'kid-1',
          signingKeyFile: keyFile,
          keyringFile: ringFile,
        },
        false,
      ),
    ).rejects.toThrow();
    await rm(dir, { recursive: true, force: true });
  });

  it('fails closed in production when configuration is missing', async () => {
    await expect(loadAccessTokenKeyring(undefined, true)).rejects.toThrow();
  });
});
