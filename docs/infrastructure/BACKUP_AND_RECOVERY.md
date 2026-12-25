# Backup and Recovery

Daily automatic backup and a tested restore are mandatory `[FROM_TZ §14.6]`. Backups are encrypted and stored
separately from the server.

All commands in this document are an **unverified design outline**. They are not an executable
production backup solution. No backup, restore, encryption, WAL, or provider behavior has been tested
in this repository. `INF-003` remains OPEN.

## 1. Status and verified current capabilities

| Capability | Status |
|---|---|
| PostgreSQL host | External to the production Compose stack (verified in `docker/production/docker-compose.yml` and `docs/infrastructure/DEPLOYMENT.md`) |
| Backup script in repository | None (verified: `scripts/` contains no backup script) |
| Production backup provider or destination | Not selected (owner/operator decision) |
| Successful restore drill | Not demonstrated |
| Production backup credentials and encryption keys | Not configured by this task |
| Prisma schema and migrations | Present (20 models, 3 migrations); `DB-001` blocks production migration execution |
| Object storage implementation | Not implemented in source; reserved/proposed only (`ENVIRONMENT_VARIABLES.md`) |
| Application configuration and secrets | Managed through the protected environment file and mounted secret files; not part of a database backup |
| Signing and encryption keys | Managed as mounted secret files; not part of a database backup |
| Source code and deployment artifacts | Version-controlled in Git; Git is not a backup substitute |

Implemented means it exists in code or Compose. Documented means it is described but not implemented.
Proposed means it is suggested but not approved. Unverified means no test or drill evidence exists.

## 2. RPO and RTO definitions

- RPO (Recovery Point Objective): the maximum acceptable data loss, measured in time.
- RTO (Recovery Time Objective): the maximum acceptable time to restore usable service.

## 3. RPO and RTO assumptions (unapproved)

The values below are assumptions or proposals. They are not approved operating requirements.

| Item | Current value | Status |
|---|---|---|
| RPO | 24 h | `[ASSUMPTION]` unapproved |
| RTO | 4 h | `[ASSUMPTION]` unapproved |
| Backup retention | 30 daily, 12 monthly | `[PROPOSED]` unapproved |
| Restore drill frequency | Monthly | `[PROPOSED]` unapproved |

`[OPEN_QUESTION]` The technical specification does not state RPO or RTO. These must be confirmed with the owner.

Owner decisions required before approval:

- Maximum acceptable data loss.
- Maximum acceptable recovery time.
- Business operating hours and maintenance windows.
- Recovery priority and which services must return first.
- Critical business data and acceptable loss per data class.
- Required recovery scenarios (accidental deletion, corruption, host failure, total loss, ransomware, key loss, backup corruption).

Do not convert these assumptions into approved targets.

## 4. Backup architecture comparison

### Option A — Logical backups (`pg_dump`)

- Advantages: portable across PostgreSQL versions; selective table or schema restore; readable with standard tools; low provider dependency.
- Limitations: slower for large databases; no point-in-time recovery; one snapshot per run; long dumps can hold a consistent snapshot; restore time grows with size.
- Required privileges: `CONNECT`, `USAGE`, and `SELECT` on all backed-up objects, or a privileged role; global objects need a superuser or a separate globals dump.
- Operational complexity: moderate.
- RPO/RTO suitability: RPO equals the backup interval unless combined with WAL; RTO equals restore plus verification time.
- Provider dependencies: low (client tooling only).
- Evidence needed: successful dump and restore drill; measured dump and restore duration; verified row counts and integrity.

### Option B — Physical backups (base backups)

- Advantages: faster full-cluster restore; exact binary copy; useful for large databases.
- Limitations: PostgreSQL-version and host compatible; requires filesystem or replication access; cannot selectively restore tables; restores the whole cluster.
- Required privileges: replication privilege or superuser; filesystem or archive access on the database host.
- Operational complexity: high.
- RPO/RTO suitability: RPO equals the backup interval unless combined with WAL; RTO can be lower for full-cluster recovery.
- Provider dependencies: high (requires database-host access).
- Evidence needed: confirmed host access; successful base backup and restore; version and platform compatibility test.

### Option C — WAL archiving and point-in-time recovery (PITR)

- Advantages: near-continuous recovery point; transaction-level recovery; can recover to a chosen time.
- Limitations: storage cost and WAL retention; complex restore and replay; requires `archive_mode`; needs monitoring and alerting for archive gaps.
- Required privileges: superuser or archive configuration rights; storage access for WAL.
- Operational complexity: high.
- RPO/RTO suitability: best RPO; RTO depends on replay time and verification.
- Provider dependencies: high (requires database configuration and WAL access).
- Evidence needed: successful WAL archiving test; PITR drill to a chosen timestamp; archive-gap monitoring.

### Option D — Provider-managed backups

- Advantages: automated snapshots; possible native PITR; restore to a new instance; less operator work.
- Limitations: provider lock-in; export portability risk; retention and cost vary; independent recovery access depends on account separation; capabilities must be verified.
- Required privileges: provider identity and access management permissions.
- Operational complexity: low to moderate.
- RPO/RTO suitability: depends on provider features and settings.
- Provider dependencies: high (single provider).
- Evidence needed: verified provider capabilities; successful restore to a new instance; tested export or portability path.

### Option E — Hybrid strategy

Combine provider-native recovery for fast restore with portable logical exports for portability and audit.

- Advantages: fast primary recovery plus an independent portable copy; reduces single-provider lock-in for critical data.
- Limitations: higher cost and complexity; two recovery paths to test and maintain; more storage.
- Required privileges: both database and provider privileges.
- Operational complexity: high.
- RPO/RTO suitability: best combined RPO/RTO when both paths are tested.
- Provider dependencies: medium to high.
- Evidence needed: both recovery paths drilled; measured RPO and RTO for each.

Do not assume the external PostgreSQL host supports physical backups or WAL access. No commercial provider is selected by this document.

### Conditional recommendation

- Baseline minimum for all hosting models: encrypted logical backups with a tested restore and measured RPO and RTO.
- If the external PostgreSQL is provider-managed and verified to support snapshots or PITR: use provider-native recovery as the primary path, plus periodic portable logical exports.
- If the external PostgreSQL is self-hosted and host access is approved: evaluate physical backups and WAL archiving only after a successful test; otherwise keep logical backups as the baseline.
- Advanced options require owner approval and verified evidence before use.

## 5. Backup security architecture

- Dedicated backup identity with least privilege. It must not have write, schema, or migration permissions on application tables.
- `PGPASSFILE` handling:
  - Set `PGPASSFILE` to the path of a protected password file.
  - Supply non-password parameters through `PGHOST`, `PGPORT`, `PGDATABASE`, and `PGUSER`.
  - Use `pg_dump --no-password` so unattended execution fails instead of prompting.
  - The password file must use Unix permissions `0600`.
  - Do not use `PGPASSWORD` or password-bearing `DATABASE_URL` command arguments.
- `.pgpass` escaping: colon (`:`) and backslash (`\`) characters in any field must be escaped with a backslash. Review password values for these characters before use.
- Filesystem permissions: `umask 077`; backup files and temporary files must be owner-readable only.
- Encryption in transit: TLS for database connections and for upload to the backup destination.
- Encryption at rest: client-side encryption, provider-side encryption, or both. Client-side encryption keeps key control with the owner. Provider-side encryption is simpler but depends on provider access controls.
- Key custody: store encryption keys separately from backup storage and separately from the primary application host. Do not store encryption keys only on the server that holds the backups.
- Key separation: backup storage credentials and encryption keys must not be the same secret.
- Key rotation: document rotation steps and re-encryption or dual-key support.
- Recovery-key availability: the restore process must remain possible if the primary application host is lost. Store keys and recovery runbooks in an independent location with break-glass access.
- Immutable or object-locked copies: use where the destination supports them, to protect against ransomware and accidental deletion.
- Separate account, project, or region: store backups in a separate trust boundary from the primary database and application.
- Audit logs: record backup and restore access, including identity, time, and action.
- Retention and deletion policy: owner decision. Candidate retention is proposed only. Deletion must be logged. `rm` does not guarantee secure erasure; minimize plaintext lifetime and use restrictive temporary storage.

## 6. Backup scope

Data that belongs in a database backup:

- PostgreSQL database: users, sessions, refresh tokens, OTP codes and grants, rate-limit attempts, roles and permissions, companies, branches, stores, dealers, products, dealer offers, contact events, and audit logs.

PostgreSQL global objects:

- Database-level objects are covered by `pg_dump`: tables, indexes, constraints, sequences, functions, and views.
- Global objects are not covered by a normal database dump: roles, role memberships, and tablespaces.
- A valid restore requires matching ownership and grants.
- Use a separate globals backup or an approved alternative recovery mechanism.
- A complete global dump or restore may require elevated privileges; the regular least-privilege application backup identity is not assumed to perform them.
- Define a separate, explicitly approved operator or provider-managed path for global objects.
- Do not assume production superuser access.

Data that does not belong in a database backup:

- Application configuration and secrets (protected environment file).
- Signing and encryption keys (mounted secret files).
- Source code and deployment artifacts (Git and build pipeline).
- Object storage: not implemented in this repository. If upload features are added later, add bucket inventory, versioning, and object backup to this document.

Secrets must be managed separately from database backups. Do not include `DATABASE_URL`, OTP values, passwords, tokens, or signing keys in backup content or backup logs.

## 7. Restore and disaster recovery design

Recovery scenarios:

1. Accidental record deletion.
2. Logical database corruption.
3. Database host failure.
4. Complete infrastructure loss.
5. Ransomware or compromised credentials.
6. Backup encryption-key loss.
7. Backup corruption or incomplete upload.

Safe recovery workflow:

1. Declare the incident and authorize recovery.
2. Select a recovery point.
3. Verify backup integrity.
4. Retrieve encryption keys through the approved recovery process.
5. Restore into an isolated new database. Never restore over the live production database by default.
6. Verify schema and migration compatibility.
7. Verify roles and permissions.
8. Verify critical data integrity.
9. Run application smoke tests.
10. Record actual RPO and RTO.
11. Obtain owner sign-off before traffic cutover.

## 8. Connection handling (password-file based)

Do not pass a password-bearing `DATABASE_URL` as a command-line argument. Do not use `PGPASSWORD`.
Do not put credentials in command arguments or logs.

Use PostgreSQL's libpq password file mechanism:

- Set `PGPASSFILE` to the path of a protected password file.
- Supply non-password parameters through `PGHOST`, `PGPORT`, `PGDATABASE`, and `PGUSER`.
- Use `pg_dump --no-password` so unattended execution fails instead of prompting.
- The password file must use Unix permissions `0600`.

`.pgpass` format:

```text
hostname:port:database:username:password
```

Connection parameters and `PGPASSFILE` must be supplied through the approved protected
execution environment. They must not be echoed, logged, or stored in reports.

Illustrative command:

```bash
umask 077

pg_dump \
  --no-password \
  --format=custom \
  --file="/backups/xdealer-${STAMP}.dump"
```

The example above assumes `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, and `PGPASSFILE` are already
set in the protected execution environment.

## 9. Backup script (unverified outline)

```bash
#!/usr/bin/env bash
set -euo pipefail

# Unverified design outline only. Do not treat as an approved production procedure.
STAMP=$(date -u +%Y%m%dT%H%M%SZ)

umask 077

pg_dump \
  --no-password \
  --format=custom \
  --file="/backups/xdealer-${STAMP}.dump"

# Encrypt the dump. Recipient/identity is an owner/operator decision.
gpg --encrypt --recipient "<backup-encryption-recipient>" "/backups/xdealer-${STAMP}.dump"

# Destination is an owner/operator decision. Do not use a real bucket here.
aws s3 cp "/backups/xdealer-${STAMP}.dump.gpg" "<backup-destination>/db/${STAMP}.dump.gpg"

rm -f "/backups/xdealer-${STAMP}.dump" "/backups/xdealer-${STAMP}.dump.gpg"
```

Plaintext handling guidance:

- The outline above writes a plaintext dump to disk before encryption. Treat this as plaintext exposure.
- Prefer streaming encryption and decryption where technically appropriate, so plaintext is not written to disk.
- `umask 077` only restricts file permissions. It does not encrypt or securely erase data.
- If streaming is unavailable, write plaintext only to protected temporary storage with restrictive permissions.
- Clean up temporary plaintext on both success and failure.
- `rm` does not guarantee secure erasure.
- Verify checksums or integrity for both the backup and the uploaded copy.
- Handle incomplete uploads by validating size or checksum before accepting the backup.
- Encryption recipient/identity is an owner/operator decision.
- Backup destination is an owner/operator decision.
- Retention values are proposed and unverified.
- WAL archiving is proposed and unverified.

## 10. Restore procedure (unverified outline)

```bash
# 1. Provision a clean database (never restore over live prod)
createdb xdealer_restore

# 2. Decrypt (recipient/identity is an owner/operator decision)
gpg --decrypt xdealer-YYYYMMDD.dump.gpg > restore.dump

# 3. Restore
pg_restore -d xdealer_restore --clean --if-exists restore.dump

# 4. Verify
psql xdealer_restore -c "select count(*) from products;"

# 5. Point a staging instance at it and smoke-test
```

Plaintext handling guidance:

- The outline above writes decrypted plaintext to `restore.dump`. Treat this as plaintext exposure.
- Prefer streaming decryption and restore where technically appropriate.
- If streaming is unavailable, write decrypted data only to protected temporary storage with restrictive permissions.
- Clean up temporary plaintext on both success and failure.
- `rm` does not guarantee secure erasure.

PostgreSQL global objects and permissions:

- `pg_dump` does not dump cluster-global objects such as roles and tablespaces.
- `pg_dumpall --globals-only` can export global objects, including roles, role memberships, tablespaces, and relevant configuration-parameter privilege grants.
- A complete global dump may require elevated privileges.
- Restoring roles and tablespaces may also require elevated privileges.
- Do not assume the regular least-privilege application backup identity can perform these operations.
- Define a separate, explicitly approved operator or provider-managed path for global objects.
- Keep credentials and exported role definitions protected and encrypted.
- `--no-role-passwords` is an optional security choice. With it, restored roles have no passwords, so password authentication must be provisioned and tested separately.
- Do not assume production superuser access and do not prescribe a real credential.
- Verify role ownership and permissions after restore.

Restore connection parameters must also come from the protected execution environment. Do not put
credentials in command arguments or logs.

## 11. Restore-drill acceptance criteria

No criterion is marked passed. Evidence is required for each.

Validation environments:

- Criteria 1 through 11 can be validated first in a disposable or synthetic environment without production access.
- Criteria 12 through 14 require production-source data and explicit operator authorization.
- Passing a synthetic validation does not count as production recovery verification.

| # | Criterion | Test method | Expected result | Evidence required | Responsible party | Synthetic/disposable validation without production access | Production-source validation requires operator authorization |
|---|---|---|---|---|---|---|---|
| 1 | Backup creation succeeds | Run the approved backup process in an approved environment | Backup file created with expected name and size | Backup log and file listing | Infrastructure operator | Yes | Yes |
| 2 | Backup integrity is verified | Validate the backup file format and checksum | Backup is readable and checksum matches | Validation output | Infrastructure operator | Yes | Yes |
| 3 | Encryption and decryption are verified | Encrypt a test backup and decrypt it with the approved key process | Decrypted content matches the original | Decryption test record | Infrastructure operator | Yes | Yes |
| 4 | Independent key recovery works | Retrieve the encryption key through the approved recovery process without the primary host | Key is recovered and decryption succeeds | Recovery test record | Operations owner + Infrastructure operator | Yes | Yes |
| 5 | Restore into an isolated environment succeeds | Restore the backup into a new disposable database | Restore completes without errors | Restore log | Infrastructure operator + Application engineering | Yes | Yes |
| 6 | Database integrity is verified | Run schema, constraint, row-count, role ownership, and permission checks on the restored database | Schema matches expected migration state; critical row counts match source within expectation; role ownership and permissions are verified | Verification report | Application engineering | Yes | Yes |
| 7 | Application connectivity works | Start an application instance against the restored database | Application starts and connects successfully | Startup log | Application engineering | Yes | Yes |
| 8 | Authentication smoke test passes | Log in with a test account against the restored database | Login succeeds and session is created | Smoke-test record | Application engineering | Yes | Yes |
| 9 | Product catalog and offer search work | Run catalog and search queries against the restored database | Expected products and offers are returned | Smoke-test record | Application engineering | Yes | Yes |
| 10 | Dealer offer creation works | Create a test offer in the restored environment | Offer is created and retrievable | Smoke-test record | Application engineering | Yes | Yes |
| 11 | Store contact journey works | Run the store contact flow against the restored environment | Contact event is recorded | Smoke-test record | Application engineering | Yes | Yes |
| 12 | Actual RPO is measured | Compare the restored data timestamp with the incident time | Data loss is within the approved RPO | Measurement report | Infrastructure operator | No | Yes |
| 13 | Actual RTO is measured | Measure elapsed time from incident declaration to usable service | Recovery time is within the approved RTO | Measurement report | Infrastructure operator + Operations owner | No | Yes |
| 14 | Recovery report and owner sign-off are completed | Document the drill and obtain owner approval | Signed report exists | Signed report | Operations owner | No | Yes |

## 12. Failure scenarios

| Scenario | Response |
|---|---|
| Accidental deletion | Restore to a separate database; recover rows |
| Logical corruption | Restore last good backup; replay WAL if available |
| Database host failure | Rebuild database host; restore from backup |
| Complete infrastructure loss | Rebuild from Compose and restore backup and keys from independent storage |
| Ransomware or compromised credentials | Use immutable copies; rotate all credentials and keys |
| Backup encryption-key loss | Use documented key recovery or accept data loss; this is a documented risk |
| Backup corruption or incomplete upload | Use the previous verified backup; alert on backup failure |

## 13. Secrets and keys

- Backup encryption keys are stored separately from backups.
- Key rotation is documented.
- Losing the key means losing the backup. This is a documented risk.
- Encryption recipient/identity is an owner/operator decision.
- Restore must remain possible if the primary application host is lost.

## 14. Production backup architecture decision note

`pg_dump` provides logical backups. The final production strategy must be selected according to
database size, RPO/RTO, recovery objectives, and the selected PostgreSQL hosting model.

Evaluate the need for:

- Logical backups (`pg_dump`).
- Physical backups or provider snapshots.
- WAL archiving / point-in-time recovery.
- Restore drills.

Do not select a production provider or claim that point-in-time recovery exists. These are
owner/operator decisions and require verification evidence.

## 15. Owner decisions required

- Approved RPO and RTO.
- Backup destination, account, project, and region.
- Backup identity and access model.
- Encryption approach and key custody.
- Retention and deletion policy.
- Restore drill schedule and owner.
- Whether physical backups or WAL archiving are feasible.
- Whether provider-managed backups are used.

## 16. Responsibilities

- Target operating responsibility (future requirement): backup runs automatically and failure alerts operations. Automated backup execution and failure alerting are not implemented or verified.
- Restore drill has an owner and a report.
- Evidence kept for audits and client handover `[FROM_TZ §20]`.
- `INF-003` remains OPEN until a tested backup and successful restore drill are demonstrated.
