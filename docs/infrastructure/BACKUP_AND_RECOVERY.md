# Backup and Recovery

Daily automatic backup and a tested restore are mandatory `[FROM_TZ §14.6]`. Backups are encrypted and stored
separately from the server.

All commands in this document are an **unverified design outline**. They are not an executable
production backup solution. No backup, restore, encryption, WAL, or provider behavior has been tested
in this repository. `INF-003` remains OPEN.

## 1. Status

- Status: **unverified design outline only**.
- No backup script is present in this repository.
- No restore drill has been performed.
- No production database host, username, password, recipient, bucket, or storage location is defined here.
- Do not run these commands against production without owner/operator approval and a reviewed runbook.

## 2. Targets

| Item | Target |
|---|---|
| RPO (max data loss) | 24 h `[ASSUMPTION]` |
| RTO (restore time) | 4 h `[ASSUMPTION]` |
| Backup retention | 30 daily, 12 monthly `[PROPOSED]` |
| Restore test | Monthly `[PROPOSED]` |

`[OPEN_QUESTION]` The TZ does not state RPO/RTO; these are assumptions to confirm with the client.

## 3. What is backed up

| Data | Method |
|---|---|
| PostgreSQL | Logical backup (`pg_dump`, custom format) plus an evaluated physical/WAL strategy `[PROPOSED]` |
| Object storage | Bucket inventory + versioning |
| Configuration | Encrypted secrets export (separate vault) |
| Code | Git repository (not a backup substitute) |

## 4. Schedule

| Job | Frequency | Retention |
|---|---|---|
| Full DB dump | Daily 02:00 | 30 days |
| Monthly archive | Monthly | 12 months |
| Bucket inventory | Daily | 30 days |
| Restore drill | Monthly (staging) | Report kept |

## 5. Storage location

- Encrypted (for example GPG or provider-side encryption).
- Off-server: separate bucket/region/account `[PROPOSED]`.
- Access limited to operations; access audited.
- Never stored in the application's own bucket without separate credentials.
- Real storage location, bucket name, region, and account are owner/operator decisions.

## 6. Connection handling (password-file based)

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

## 7. Backup script (unverified outline)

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

Notes on this outline:

- The temporary plaintext dump must be created with restrictive permissions and removed promptly.
- Encryption recipient/identity is an owner/operator decision.
- Backup destination is an owner/operator decision.
- Retention values are proposed and unverified.
- WAL archiving is proposed and unverified.

## 8. Restore procedure (unverified outline)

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

Restore connection parameters must also come from the protected execution environment. Do not put
credentials in command arguments or logs.

## 9. Restore test checklist

- [ ] Backup file decrypts successfully.
- [ ] Restore completes without errors.
- [ ] Row counts match the source within expectation.
- [ ] Application starts against the restored DB.
- [ ] Login, search, offer creation smoke tests pass.
- [ ] Test result documented with date.

## 10. Failure scenarios

| Scenario | Response |
|---|---|
| DB corruption | Restore last good dump; replay WAL if available |
| Accidental deletion | Restore to a separate DB; recover rows |
| Ransomware | Immutable/offline copies; rotate credentials |
| Server loss | Rebuild from compose + restore backup |

## 11. Secrets and keys

- Backup encryption keys stored separately from backups.
- Key rotation documented.
- Losing the key means losing the backup — this is a documented risk.
- Encryption recipient/identity is an owner/operator decision.

## 12. Production backup architecture decision note

`pg_dump` provides logical backups. The final production strategy must be selected according to
database size, RPO/RTO, recovery objectives, and the selected PostgreSQL hosting model.

Evaluate the need for:

- Logical backups (`pg_dump`).
- Physical backups or provider snapshots.
- WAL archiving / point-in-time recovery.
- Restore drills.

Do not select a production provider or claim that point-in-time recovery exists. These are
owner/operator decisions and require verification evidence.

## 13. Responsibilities

- Backup runs automatically; failure alerts operations.
- Restore drill has an owner and a report.
- Evidence kept for audits / client handover `[FROM_TZ §20]`.
- `INF-003` remains OPEN until a tested backup and successful restore drill are demonstrated.