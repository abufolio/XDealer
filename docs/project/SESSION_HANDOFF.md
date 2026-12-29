# Resume XDealer

Branch `fix/telegram-phase-1b-audit-corrections`, Draft PR #6. Verified takeover SHA `5f6ea69571d0b079612c064e796819cec8abffc7`. Check current HEAD and GitHub before resuming. Use git log for subsequent documentation and implementation commits.

Start with backlog item 1. Inspect telegram-owner-policy.ts, app.factory.ts and the 1B.8A tests under apps/api/src. The callback actor and the author of the original bot message differ. Check queued events independently of HTTP admission. No real bot, protected secrets or local DB access. Read AGENTS.md for validation and permissions.
