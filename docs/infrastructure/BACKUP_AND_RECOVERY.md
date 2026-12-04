# Backup and Recovery

Daily automatic backup and a tested restore are mandatory `[FROM_TZ §14.6]`. Backups are encrypted and stored
separately from the server.

## 1. Targets

| Item | Target |
|---|---|
| RPO (max data loss) | 24 h `[ASSUMPTION]` |
| RTO (restore time) | 4 h `[ASSUMPTION]` |
| Backup retention | 30 daily, 12 monthly `[PROPOSED]` |
| Restore test | Monthly `[PROPOSED]` |

`[OPEN_QUESTION]` The TZ does not state RPO/RTO; these are assumptions to confirm with the client.

## 2. What is backed up

| Data | Method |
|---|---|
| PostgreSQL | `pg_dump` (custom format) + WAL archiving `[PROPOSED]` |
| Object storage | Bucket inventory + versioning |
| Configuration | Encrypted secrets export (separate vault) |
| Code | Git repository (not a backup substitute) |

## 3. Schedule

| Job | Frequency | Retention |
|---|---|---|
| Full DB dump | Daily 02:00 | 30 days |
| Monthly archive | Monthly | 12 months |
| Bucket inventory | Daily | 30 days |
| Restore drill | Monthly (staging) | Report kept |

## 4. Storage location

- Encrypted (e.g. GPG or provider-side encryption).
- Off-server: separate bucket/region/account `[PROPOSED]`.
- Access limited to operations; access audited.
- Never stored in the application's own bucket without separate credentials.

## 5. Backup script (outline)

```bash
#!/usr/bin/env bash
set -euo pipefail
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
pg_dump "$DATABASE_URL" -Fc -f "/backups/xdealer-$STAMP.dump"
gpg --encrypt --recipient ops@xdealer.uz "/backups/xdealer-$STAMP.dump"
aws s3 cp "/backups/xdealer-$STAMP.dump.gpg" "s3://xdealer-backups/db/$STAMP.dump.gpg"
rm -f "/backups/xdealer-$STAMP.dump" "/backups/xdealer-$STAMP.dump.gpg"
```

## 6. Restore procedure

```bash
# 1. Provision a clean database (never restore over live prod)
createdb xdealer_restore
# 2. Decrypt
gpg --decrypt xdealer-YYYYMMDD.dump.gpg > restore.dump
# 3. Restore
pg_restore -d xdealer_restore --clean --if-exists restore.dump
# 4. Verify
psql xdealer_restore -c "select count(*) from products;"
# 5. Point a staging instance at it and smoke-test
```

## 7. Restore test checklist

- [ ] Backup file decrypts successfully.
- [ ] Restore completes without errors.
- [ ] Row counts match the source within expectation.
- [ ] Application starts against the restored DB.
- [ ] Login, search, offer creation smoke tests pass.
- [ ] Test result documented with date.

## 8. Failure scenarios

| Scenario | Response |
|---|---|
| DB corruption | Restore last good dump; replay WAL if available |
| Accidental deletion | Restore to a separate DB; recover rows |
| Ransomware | Immutable/offline copies; rotate credentials |
| Server loss | Rebuild from compose + restore backup |

## 9. Secrets and keys

- Backup encryption keys stored separately from backups.
- Key rotation documented.
- Losing the key means losing the backup — this is a documented risk.

## 10. Responsibilities

- Backup runs automatically; failure alerts operations.
- Restore drill has an owner and a report.
- Evidence kept for audits / client handover `[FROM_TZ §20]`.
