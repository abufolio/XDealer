# Access-Token Key Management Runbook

- **Status:** Operational runbook. Documentation only. No source code, schema, migration, SQL, Docker or dependency change.
- **Subject:** Production management of the Ed25519 access-token signing and verification keys for the XDealer API.
- **Source of truth:** `apps/api/src/auth/access-token-keyring.ts`, `apps/api/src/auth/access-token-contract.ts`, `apps/api/src/auth/ed25519-access-token-verifier.ts`, `apps/api/src/config/env.ts`, `docs/backend/AUTHENTICATION.md`, `docs/infrastructure/ENVIRONMENT_VARIABLES.md`, `docs/architecture-review/IDENTITY_PLATFORM_ARCHITECTURE.md`.
- **Approved policy:** Ed25519; access-token maximum lifetime 900 seconds; clock skew 60 seconds; mandatory `kid`; trusted keyring only. These values are fixed by approved policy and are not configurable at runtime.

## 1. Purpose

This runbook tells operators how to generate, store, distribute, rotate, revoke and recover the Ed25519 keys that sign and verify XDealer access tokens. It covers normal operations and emergency response. It does not change code or configuration.

## 2. Approved token policy

| Item | Value |
|---|---|
| Algorithm | Ed25519 |
| Access-token maximum lifetime | 900 s |
| Clock skew | 60 s |
| `kid` | Mandatory on every token |
| Verification source | Trusted keyring only |
| Refresh tokens | Opaque, rotating, strict reuse detection |

The verifier accepts only tokens whose `kid` exists in the trusted keyring. A token signed by a key that is not in the keyring is rejected. The verifier uses `jose` for JOSE validation. No custom JWT or crypto parser is used.

## 3. Key material and storage policy

- The signing private key is a single Ed25519 private key in PKCS#8 PEM form.
- The verification keyring is a JSON file that holds one or more public keys, each tagged with a `kid`.
- Private keys and keyring files live on the API host filesystem. They are never stored in source code, environment variable values, the database, logs, Docker images or backups of the repository.
- The private key file and the keyring file are separate files. The private key file holds only the active signing key. The keyring file holds every public key that verifiers must trust.
- File paths are supplied through environment variables. Do not write real paths into documentation or commits.

### 3.1 Environment variables

| Variable | Meaning |
|---|---|
| `ACCESS_TOKEN_ISSUER` | Issuer claim value |
| `ACCESS_TOKEN_AUDIENCE` | Audience claim value |
| `ACCESS_TOKEN_CLIENT_ID` | Expected client identifier |
| `ACCESS_TOKEN_SIGNING_KID` | `kid` of the active signing key |
| `ACCESS_TOKEN_SIGNING_KEY_FILE` | Path to the active private key file |
| `ACCESS_TOKEN_KEYRING_FILE` | Path to the trusted public-key keyring file |

All six values are required together. Partial configuration fails startup validation. The issuer must be non-empty, no more than 255 characters, and have no leading or trailing whitespace. The audience must be a single string with no whitespace, no more than 255 characters. The client identifier must match the configured pattern.

## 4. File permission policy

The implementation checks file permissions on non-Windows systems:

```
(metadata.mode & 0o077) !== 0  -> rejected
```

Any group or other permission bit causes startup failure.

- Recommended mode for the private key file: `0400` (owner read only).
- Accepted modes: any mode where group and other bits are zero, such as `0400` or `0600`.
- On Windows the permission check is skipped. Rely on NTFS ACLs restricted to the service account.
- The keyring file holds public keys and may be readable by the service account. Keep group and other bits clear as well, because the same check applies.
- Files must be owned by the service account that runs the API.

## 5. Key-pair generation

Generate a new Ed25519 key pair with OpenSSL:

```
openssl genpkey -algorithm Ed25519 -out <private-key-file>
openssl pkey -in <private-key-file> -pubout -out <public-key-file>
```

Rules:

- Generate keys on a trusted workstation or the production host, never in CI or a shared shell history that is logged.
- Use a unique `kid` for each new key. A `kid` is an opaque string. Use a date and sequence, for example `2026-12-21-01`. Do not put secrets in the `kid`.
- Protect the generated private key immediately: set mode `0400` and move it to the configured path.
- Delete temporary copies and shell history entries that contain the key.
- Never print the private key to a terminal, log, ticket or chat.

## 6. Trusted public-key distribution

The keyring file is a JSON document:

```json
[
  { "kid": "2026-12-21-01", "publicKey": "-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----" }
]
```

Rules:

- Maximum 64 keys per keyring.
- Maximum 64 KiB file size.
- Maximum 8192 characters per public key entry.
- Each `kid` must be unique within the keyring.
- Public keys must be SPKI PEM. The implementation validates that the key is Ed25519.
- Distribute the keyring to every API instance that verifies tokens. All instances must see the same trusted set before a new signing key is used.
- Distribute by configuration management or secret store, not by committing to Git.

## 7. Initial key configuration

1. Generate the first key pair (Section 5).
2. Create the keyring file containing the matching public key under the chosen `kid`.
3. Set the six environment variables (Section 3.1).
4. Set file permissions (Section 4).
5. Start the API. Startup validation confirms the configuration (Section 12).
6. Issue a test token and verify it with a protected endpoint.
7. Record the `kid`, generation date and owner in the key inventory. Do not record paths or key material.

## 8. Normal key rotation

Goal: introduce a new signing key without invalidating tokens that are still within their lifetime.

Procedure:

1. Generate a new key pair with a new `kid` (Section 5).
2. Add the new public key to the keyring file. Keep the old public key in the keyring.
3. Deploy the updated keyring to every verifier instance. Wait until all instances have loaded it.
4. Set `ACCESS_TOKEN_SIGNING_KID` to the new `kid` and point `ACCESS_TOKEN_SIGNING_KEY_FILE` to the new private key file.
5. Deploy the signing configuration to the issuer instance.
6. Confirm startup validation passes and new tokens carry the new `kid`.
7. Keep the old public key in the keyring for the retention window (Section 9).
8. After the retention window, remove the old public key (Section 11).

Order matters. The new public key must be trusted before the new private key signs tokens. Otherwise tokens signed by the new key are rejected.

## 9. Old public-key retention

Minimum retention is derived from approved policy:

```
minimum retention = access-token maximum lifetime + clock skew
                  = 900 s + 60 s
                  = 960 s (16 minutes)
```

Reason: a token signed immediately before rotation can remain valid for up to 900 s, plus 60 s of clock skew accepted by verifiers. The old public key must remain trusted until every such token has expired.

Recommended operational margin: retain old public keys for 24 hours. This covers deployment propagation delays, instance restarts, clock drift and rollback safety. The 24-hour value is a recommendation, not an approved policy. Promoting it to a requirement needs owner approval.

For emergency rotation after compromise, do not retain the compromised key. Remove it immediately (Section 10).

## 10. Emergency rotation after private-key compromise

Treat a suspected private-key compromise as an incident.

1. Stop issuance on the compromised key: generate a new key pair and switch `ACCESS_TOKEN_SIGNING_KID` to the new key.
2. Remove the compromised public key from the keyring immediately. Do not wait for the retention window.
3. Deploy keyring and signing changes to all instances.
4. All tokens signed by the compromised key now fail verification. Users must re-authenticate.
5. Revoke all sessions in the database for hygiene, because refresh tokens remain valid independently of access-token keys. Coordinate with the refresh-token operational procedure.
6. Rotate any other secrets that were exposed alongside the key.
7. Investigate the compromise: host access, file permissions, backups, logs.
8. Document the incident and the new key inventory entry.

Because access tokens are stateless, removing the public key is the only way to invalidate them before expiry. There is no per-token revocation for access tokens.

## 11. Key removal procedure

1. Confirm the retention window has passed for normal removal, or that an emergency requires immediate removal.
2. Remove the public key entry from the keyring file.
3. Deploy the keyring to all instances.
4. Confirm startup validation passes and no tokens with the removed `kid` are expected to be valid.
5. Archive the old private key file in the secure vault if policy requires, then delete it from the host. Do not delete before the retention window.

## 12. Startup validation and troubleshooting

Startup validation performs these checks:

- All six configuration values are present together.
- The issuer value is valid (non-empty, within length, no surrounding whitespace).
- The audience value is valid (single string, no whitespace, within length).
- The client identifier matches the configured pattern.
- The keyring file exists, is readable, is at most 64 KiB, parses as JSON, is non-empty, has at most 64 entries, and has unique `kid` values.
- The private key file exists, is readable, and is at most 16 KiB.
- On non-Windows systems, neither file has group or other permission bits set.
- The active `kid` exists in the keyring.
- The private key matches the active public key (probe sign and verify).

Common failures:

| Symptom | Likely cause | Action |
|---|---|---|
| API fails to start with configuration error | Missing or partial environment variables | Set all six variables together |
| Keyring file rejected | Permission bits, size over 64 KiB, invalid JSON, duplicate `kid`, empty keyring | Fix file content or permissions |
| Private key file rejected | Permission bits, size over 16 KiB, unreadable | Fix permissions or path |
| Active `kid` not found | Signing kid and keyring out of sync | Add the active public key to the keyring |
| Private key does not match active public key | Wrong key file or wrong `kid` | Regenerate or correct configuration |
| Tokens rejected with 401 after rotation | New public key not yet distributed | Deploy keyring to all verifiers before switching signing kid |
| Old tokens rejected too early | Old public key removed before retention window | Restore old public key to keyring |

## 13. Backup and recovery considerations

- Back up the keyring file and the active private key in an encrypted secret store, separate from application backups.
- Back up the key inventory (kid, dates) in the same secure store.
- Losing the private key stops new token issuance but does not break verification of existing tokens until they expire.
- Losing the keyring breaks verification of all tokens until it is restored.
- Restoring an old keyring that lacks the current signing public key breaks verification of new tokens.
- Test restore of key material in staging before relying on it.
- Never restore keys from a repository backup or a CI artifact.
- After any restore, run startup validation and issue a test token.

## 14. What this runbook does not cover

- OTP, phone, Telegram, BFF, cookies or 2FA. These are out of scope.
- Rate limiting. See the rate-limiting owner decision proposal.
- Database schema or migrations.
- Distributed key management services. Selection of such a service needs owner approval.
