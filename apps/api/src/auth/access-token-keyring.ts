import { readFile, stat } from 'node:fs/promises';

import { SignJWT, compactVerify, importPKCS8, importSPKI } from 'jose';

import type { AccessTokenConfig } from '../config/env.js';
import {
  ACCESS_TOKEN_ALG,
  ACCESS_TOKEN_KID_PATTERN,
} from './access-token-contract.js';

export const ACCESS_TOKEN_KEYRING = Symbol('xdealer.accessTokenKeyring');

export type AccessTokenKey = Awaited<ReturnType<typeof importSPKI>>;

const MAX_KEYRING_FILE_BYTES = 64 * 1024;
const MAX_PRIVATE_KEY_FILE_BYTES = 16 * 1024;
const MAX_KEYRING_KEYS = 64;

export interface KeyringPublicKeyInput {
  readonly kid: string;
  readonly publicKeyPem: string;
}

export interface CreateKeyringInput {
  readonly issuer: string;
  readonly audience: string;
  readonly clientId: string;
  readonly activeKid: string;
  readonly privateKeyPem: string;
  readonly publicKeys: readonly KeyringPublicKeyInput[];
}

function staticError(message: string): Error {
  return new Error(message);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Trusted local Ed25519 keyring.
 *
 * Verification keys are selected only by the exact `kid` header from this
 * object. The signer uses exactly one active `kid`. A rotated signing key keeps
 * its old verification keys in the keyring until outstanding tokens expire.
 */
export class AccessTokenKeyring {
  readonly configured: boolean;
  readonly issuer: string;
  readonly audience: string;
  readonly clientId: string;
  readonly activeKid: string | undefined;
  readonly #privateKey: AccessTokenKey | undefined;
  readonly #publicKeys: ReadonlyMap<string, AccessTokenKey>;

  constructor(input: {
    readonly issuer: string;
    readonly audience: string;
    readonly clientId: string;
    readonly activeKid: string | undefined;
    readonly privateKey: AccessTokenKey | undefined;
    readonly publicKeys: ReadonlyMap<string, AccessTokenKey>;
  }) {
    this.configured =
      input.issuer.length > 0 &&
      input.audience.length > 0 &&
      input.clientId.length > 0 &&
      input.activeKid !== undefined &&
      input.privateKey !== undefined &&
      input.publicKeys.has(input.activeKid);
    this.issuer = input.issuer;
    this.audience = input.audience;
    this.clientId = input.clientId;
    this.activeKid = input.activeKid;
    this.#privateKey = input.privateKey;
    this.#publicKeys = new Map(input.publicKeys);
  }

  get privateKey(): AccessTokenKey | undefined {
    return this.#privateKey;
  }

  getPublicKey(kid: string): AccessTokenKey | undefined {
    return this.#publicKeys.get(kid);
  }
}

/** Unconfigured keyring for non-production fail-closed behavior. */
export function unconfiguredAccessTokenKeyring(): AccessTokenKeyring {
  return new AccessTokenKeyring({
    issuer: '',
    audience: '',
    clientId: '',
    activeKid: undefined,
    privateKey: undefined,
    publicKeys: new Map(),
  });
}

/** Build and validate a keyring from already-trusted key material. */
export async function createAccessTokenKeyring(
  input: CreateKeyringInput,
): Promise<AccessTokenKeyring> {
  try {
    if (
      typeof input !== 'object' ||
      input === null ||
      !AKID.test(input.activeKid) ||
      input.publicKeys.length === 0 ||
      input.publicKeys.length > MAX_KEYRING_KEYS
    ) {
      throw staticError('Invalid access-token keyring configuration.');
    }

    const publicKeys = new Map<string, AccessTokenKey>();
    for (const entry of input.publicKeys) {
      if (
        typeof entry !== 'object' ||
        entry === null ||
        typeof entry.kid !== 'string' ||
        !AKID.test(entry.kid) ||
        typeof entry.publicKeyPem !== 'string' ||
        entry.publicKeyPem.length === 0 ||
        publicKeys.has(entry.kid)
      ) {
        throw staticError('Invalid access-token keyring configuration.');
      }
      publicKeys.set(entry.kid, await importSPKI(entry.publicKeyPem, ACCESS_TOKEN_ALG));
    }

    const activePublic = publicKeys.get(input.activeKid);
    if (activePublic === undefined) {
      throw staticError('Invalid access-token keyring configuration.');
    }

    const privateKey = await importPKCS8(input.privateKeyPem, ACCESS_TOKEN_ALG);

    // Fail closed when the active private key does not match its public key.
    const probe = await new SignJWT({ probe: 'key-pair-check' })
      .setProtectedHeader({ alg: ACCESS_TOKEN_ALG })
      .sign(privateKey);
    await compactVerify(probe, activePublic, { algorithms: [ACCESS_TOKEN_ALG] });

    return new AccessTokenKeyring({
      issuer: input.issuer,
      audience: input.audience,
      clientId: input.clientId,
      activeKid: input.activeKid,
      privateKey,
      publicKeys,
    });
  } catch {
    // Never include key material, file content or library errors.
    throw staticError('Invalid access-token keyring configuration.');
  }
}

const AKID = ACCESS_TOKEN_KID_PATTERN;

function parseKeyringFile(raw: string): readonly KeyringPublicKeyInput[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw staticError('Invalid access-token keyring file.');
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > MAX_KEYRING_KEYS) {
    throw staticError('Invalid access-token keyring file.');
  }
  const entries: KeyringPublicKeyInput[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    if (!isPlainObject(item)) {
      throw staticError('Invalid access-token keyring file.');
    }
    const keys = Object.keys(item);
    if (
      keys.length !== 2 ||
      !Object.hasOwn(item, 'kid') ||
      !Object.hasOwn(item, 'publicKey') ||
      typeof item['kid'] !== 'string' ||
      !AKID.test(item['kid']) ||
      typeof item['publicKey'] !== 'string' ||
      item['publicKey'].length === 0 ||
      item['publicKey'].length > 8192 ||
      seen.has(item['kid'])
    ) {
      throw staticError('Invalid access-token keyring file.');
    }
    seen.add(item['kid']);
    entries.push({ kid: item['kid'], publicKeyPem: item['publicKey'] });
  }
  return entries;
}

async function readBoundedFile(
  filePath: string,
  maxBytes: number,
  requireOwnerOnlyPermissions = false,
): Promise<string> {
  try {
    if (requireOwnerOnlyPermissions && process.platform !== 'win32') {
      const metadata = await stat(filePath);
      // Owner-only access: no group or other read/write/execute bits.
      if ((metadata.mode & 0o077) !== 0) {
        throw staticError('Access-token private key file permissions are too broad.');
      }
    }
    const content = await readFile(filePath);
    if (content.byteLength > maxBytes) {
      throw staticError('Access-token key file is too large.');
    }
    return content.toString('utf8');
  } catch {
    throw staticError('Access-token key file cannot be read.');
  }
}

/** Load the runtime keyring from validated configuration. */
export async function loadAccessTokenKeyring(
  config: AccessTokenConfig | undefined,
  isProduction: boolean,
): Promise<AccessTokenKeyring> {
  const allMissing =
    config === undefined ||
    (config.issuer === undefined &&
      config.audience === undefined &&
      config.clientId === undefined &&
      config.signingKid === undefined &&
      config.signingKeyFile === undefined &&
      config.keyringFile === undefined);

  if (allMissing) {
    if (isProduction) {
      throw staticError('Access-token configuration is required in production.');
    }
    return unconfiguredAccessTokenKeyring();
  }

  if (
    config.issuer === undefined ||
    config.audience === undefined ||
    config.clientId === undefined ||
    config.signingKid === undefined ||
    config.signingKeyFile === undefined ||
    config.keyringFile === undefined
  ) {
    throw staticError('Access-token configuration is incomplete.');
  }

  const keyringRaw = await readBoundedFile(config.keyringFile, MAX_KEYRING_FILE_BYTES);
  const privateKeyPem = await readBoundedFile(
    config.signingKeyFile,
    MAX_PRIVATE_KEY_FILE_BYTES,
    true,
  );
  const publicKeys = parseKeyringFile(keyringRaw);

  return createAccessTokenKeyring({
    issuer: config.issuer,
    audience: config.audience,
    clientId: config.clientId,
    activeKid: config.signingKid,
    privateKeyPem,
    publicKeys,
  });
}
