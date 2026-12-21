import 'reflect-metadata';

import { generateKeyPairSync } from 'node:crypto';
import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';

import {
  ACCESS_TOKEN_ALG,
  ACCESS_TOKEN_TTL_SECONDS,
  ACCESS_TOKEN_TYP,
} from './access-token-contract.js';
import { createAccessTokenKeyring } from './access-token-keyring.js';
import { Ed25519AccessTokenVerifier } from './ed25519-access-token-verifier.js';

const ISSUER = 'https://api.example.test';
const AUDIENCE = 'xdealer-api';
const CLIENT_ID = 'xdealer-web';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '22222222-2222-4222-8222-222222222222';
const JTI = '33333333-3333-4333-8333-333333333333';

async function makeKeyring() {
  const pair = generateKeyPairSync('ed25519');
  const privatePem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
  const publicPem = pair.publicKey.export({ type: 'spki', format: 'pem' }) as string;
  return {
    keyring: await createAccessTokenKeyring({
      issuer: ISSUER,
      audience: AUDIENCE,
      clientId: CLIENT_ID,
      activeKid: 'kid-1',
      privateKeyPem: privatePem,
      publicKeys: [{ kid: 'kid-1', publicKeyPem: publicPem }],
    }),
    privateKey: pair.privateKey,
  };
}

async function signToken(
  privateKey: Parameters<InstanceType<typeof SignJWT>['sign']>[0],
  kid: string,
  overrides: Record<string, unknown> = {},
  headerOverrides: Record<string, unknown> = {},
) {
  const now = Math.floor(Date.now() / 1000);
  const iat = (overrides.iat as number | undefined) ?? now;
  const exp = (overrides.exp as number | undefined) ?? iat + 300;
  const jwt = new SignJWT({
    sub: USER_ID,
    sid: SESSION_ID,
    client_id: CLIENT_ID,
    jti: JTI,
    ...overrides,
  })
    .setProtectedHeader({ alg: ACCESS_TOKEN_ALG, typ: ACCESS_TOKEN_TYP, kid, ...headerOverrides })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(iat)
    .setExpirationTime(exp);
  return jwt.sign(privateKey);
}

describe('Ed25519AccessTokenVerifier', () => {
  it('verifies a valid token', async () => {
    const { keyring, privateKey } = await makeKeyring();
    const verifier = new Ed25519AccessTokenVerifier(keyring, () => new Date());
    const token = await signToken(privateKey, 'kid-1');
    const claims = await verifier.verify(token);
    expect(claims).not.toBeNull();
    expect(claims?.sub).toBe(USER_ID);
  });

  it('rejects unknown kid', async () => {
    const { keyring, privateKey } = await makeKeyring();
    const verifier = new Ed25519AccessTokenVerifier(keyring, () => new Date());
    const token = await signToken(privateKey, 'kid-2');
    expect(await verifier.verify(token)).toBeNull();
  });

  it('rejects wrong issuer', async () => {
    const { keyring, privateKey } = await makeKeyring();
    const verifier = new Ed25519AccessTokenVerifier(keyring, () => new Date());
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({ sub: USER_ID, sid: SESSION_ID, client_id: CLIENT_ID, jti: JTI })
      .setProtectedHeader({ alg: ACCESS_TOKEN_ALG, typ: ACCESS_TOKEN_TYP, kid: 'kid-1' })
      .setIssuer('https://wrong.example')
      .setAudience(AUDIENCE)
      .setIssuedAt(now)
      .setExpirationTime(now + 300)
      .sign(privateKey);
    expect(await verifier.verify(token)).toBeNull();
  });

  it('rejects wrong audience', async () => {
    const { keyring, privateKey } = await makeKeyring();
    const verifier = new Ed25519AccessTokenVerifier(keyring, () => new Date());
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({ sub: USER_ID, sid: SESSION_ID, client_id: CLIENT_ID, jti: JTI })
      .setProtectedHeader({ alg: ACCESS_TOKEN_ALG, typ: ACCESS_TOKEN_TYP, kid: 'kid-1' })
      .setIssuer(ISSUER)
      .setAudience('wrong-audience')
      .setIssuedAt(now)
      .setExpirationTime(now + 300)
      .sign(privateKey);
    expect(await verifier.verify(token)).toBeNull();
  });

  it('rejects wrong client_id', async () => {
    const { keyring, privateKey } = await makeKeyring();
    const verifier = new Ed25519AccessTokenVerifier(keyring, () => new Date());
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({ sub: USER_ID, sid: SESSION_ID, client_id: 'wrong-client', jti: JTI })
      .setProtectedHeader({ alg: ACCESS_TOKEN_ALG, typ: ACCESS_TOKEN_TYP, kid: 'kid-1' })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(now)
      .setExpirationTime(now + 300)
      .sign(privateKey);
    expect(await verifier.verify(token)).toBeNull();
  });

  it('rejects expired token', async () => {
    const { keyring, privateKey } = await makeKeyring();
    const past = Math.floor(Date.now() / 1000) - 1000;
    const verifier = new Ed25519AccessTokenVerifier(keyring, () => new Date());
    const token = await signToken(privateKey, 'kid-1', { iat: past - 300, exp: past });
    expect(await verifier.verify(token)).toBeNull();
  });

  it('rejects token with extra header jku', async () => {
    const { keyring, privateKey } = await makeKeyring();
    const verifier = new Ed25519AccessTokenVerifier(keyring, () => new Date());
    const token = await signToken(privateKey, 'kid-1', {}, { jku: 'https://evil.example/jwks' });
    expect(await verifier.verify(token)).toBeNull();
  });

  it('rejects token with crit header', async () => {
    const { keyring, privateKey } = await makeKeyring();
    const verifier = new Ed25519AccessTokenVerifier(keyring, () => new Date());
    const token = await signToken(privateKey, 'kid-1', {}, { crit: ['b64'], b64: true });
    expect(await verifier.verify(token)).toBeNull();
  });

  it('rejects token with missing jti', async () => {
    const { keyring, privateKey } = await makeKeyring();
    const verifier = new Ed25519AccessTokenVerifier(keyring, () => new Date());
    const now = Math.floor(Date.now() / 1000);
    const jwt = new SignJWT({ sub: USER_ID, sid: SESSION_ID, client_id: CLIENT_ID })
      .setProtectedHeader({ alg: ACCESS_TOKEN_ALG, typ: ACCESS_TOKEN_TYP, kid: 'kid-1' })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(now)
      .setExpirationTime(now + 300);
    const token = await jwt.sign(privateKey);
    expect(await verifier.verify(token)).toBeNull();
  });

  it('rejects maximum lifetime exceeded', async () => {
    const { keyring, privateKey } = await makeKeyring();
    const verifier = new Ed25519AccessTokenVerifier(keyring, () => new Date());
    const now = Math.floor(Date.now() / 1000);
    const token = await signToken(privateKey, 'kid-1', { iat: now, exp: now + ACCESS_TOKEN_TTL_SECONDS + 10 });
    expect(await verifier.verify(token)).toBeNull();
  });
});
