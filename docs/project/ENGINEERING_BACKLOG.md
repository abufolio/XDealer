# Engineering backlog

| Order | Dependency | Done when |
|---|---|---|
| 1. Owner identity (offline passed) | Offline 1B.8A | Bot-authored keyboard accepts the owner only. Queued work uses the same configured owner. Negative HTTP and worker tests pass |
| 2. PostgreSQL coverage (CI passed on 34ffc02) | Owner policy and registered integration harness | Retain P01–P14 in the integration manifest. Recheck the latest run after changes. Separate approval required for local DB execution |
| 3. Store journey (contact guard in PR #7) | Existing API and web contracts | PR #7 checks per-liter values and confirmation. API PG cases cover regional eligibility. Verify the full browser-to-API flow separately |
| 4. Dealer and admin | Tenant and catalog checks | Cross-company denial, revoked membership and moderation rollback have PG tests. Dealer offer edit, confirmation and archive UI resets state and ignores stale responses; API locks the offer row for mutations (Draft PR #8, CI passed). Next: moderation read permission and listing endpoint decision before admin UI |
| 5. Staging and release | Evidence and separate permissions | Approved staging transport wiring, owner smoke test and rotation drill recorded. Resolve production register gates independently |
