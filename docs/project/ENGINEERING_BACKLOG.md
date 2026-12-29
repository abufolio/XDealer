# Engineering backlog

| Order | Dependency | Done when |
|---|---|---|
| 1. Owner identity (offline passed) | Offline 1B.8A | Bot-authored keyboard accepts the owner only. Queued work uses the same configured owner. Negative HTTP and worker tests pass |
| 2. PostgreSQL coverage (CI passed on 34ffc02) | Owner policy and registered integration harness | Confirm P01–P14 execution in the current PR run. Separate approval required for local DB execution |
| 3. Store journey (contact guard in PR #7) | Existing API and web contracts | Mocked E2E verifies authorized regional comparison and contact. Document missing contract or business decisions |
| 4. Dealer and admin | Tenant and catalog checks | Verify cross-company denial, moderation, publishing and bulk workflow against MVP |
| 5. Staging and release | Evidence and separate permissions | Approved staging transport wiring, owner smoke test and rotation drill recorded. Resolve production register gates independently |
