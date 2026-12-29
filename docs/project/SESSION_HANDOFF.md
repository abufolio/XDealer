# Resume XDealer

Branch `fix/telegram-phase-1b-audit-corrections`, Draft PR #6. Verified takeover SHA `5f6ea69571d0b079612c064e796819cec8abffc7`. Check current HEAD and GitHub before resuming. Use git log for subsequent documentation and implementation commits.

Memory commit 7c63267 passed [CI 52448243164](https://github.com/abufolio/XDealer/actions/runs/52448243164). Owner enforcement and explicit transport dependencies implemented offline. Commit 0c74d98 passed [CI 52448641151](https://github.com/abufolio/XDealer/actions/runs/52448641151).

- Telegram 34ffc0289e53fc35488100a4d1a2aeb76ee8438f passed [CI 52448926815](https://github.com/abufolio/XDealer/actions/runs/52448926815). 20ff64fa0422b60c5ca9d0c37bbc750ba977d3f1 passed [CI 52449563790](https://github.com/abufolio/XDealer/actions/runs/52449563790) including strengthened P06 and P09 checks. Keep live bootstrap off. Genuine lost COMMIT acknowledgement and soak remain unverified.
- Store branch `fix/store-contact-retry-guard` at `87fda2df11e9e44bc37953a47dbfa54fd204f129` is independent of Telegram. All three jobs passed in [PR #7 CI](https://github.com/abufolio/XDealer/actions/runs/52449322888). Follow-up 64419e5be546d4c0098fb95d31f617aca5e56b28 covers unit pricing and contact confirmation. All jobs passed in [CI 52449802401](https://github.com/abufolio/XDealer/actions/runs/52449802401). The separate main-based branch lacks these memory files. Read apps/web/AGENTS.md before edits.
- Next inspect dealer offer lifecycle in apps/web/src/features/dealer-offers and apps/api/src/dealer-offers. Start with stale edit and archive responses across company changes. Use a separate branch from verified main for unrelated changes. Keep both reviews Draft. No local DB access, live bot, deployment or protected secrets.
