# Company Logo URL Policy

- **Decision:** `ODR-ADMIN-13` — Company Logo URL Security and Media Allowlist Policy (approved 2027-01-01).
- **Implementation:** ADMIN-05 (`apps/api/src/common/company-logo-url.ts`). No storage provider, production domain or external media fetch is selected.
- **Database Freeze:** NO-GO. Stored values are never rewritten; no schema or migration change exists.

## 1. Configuration

`COMPANY_LOGO_ALLOWED_HOSTS` is an optional, non-secret API configuration key. It is a comma-separated list of
bare hostnames.

```dotenv
COMPANY_LOGO_ALLOWED_HOSTS=cdn.example.test,media.example.test
```

Rules:

- Entries are trimmed and normalized to lower case. Duplicates are removed.
- Wildcards (`*`, `*.example.test`), schemes, ports, paths, credentials, query/fragment and empty entries are rejected.
  Invalid configuration stops API startup with a key-and-rule error and never prints the value.
- Missing, empty or whitespace-only configuration means **no approved hosts** (fail closed). Startup stays valid.
- No hostname is approved implicitly. `localhost` is not trusted automatically; it must be listed explicitly and is
  still subject to the production HTTPS rule.
- Tests use reserved synthetic example domains only. No production domain is configured in this repository.

## 2. URL validation

An accepted logo value must:

- be an absolute `https:` URL (or `http:` only outside production, with an approved host);
- use an exact host from `COMPANY_LOGO_ALLOWED_HOSTS` (case-insensitive host comparison, no subdomain matching,
  no suffix/substring matching);
- not contain embedded username/password credentials;
- not be protocol-relative (`//host/...`);
- not use a non-default port;
- not contain whitespace, control characters or backslashes;
- be 1 to 2048 characters and parse as a valid URL.

`javascript:`, `data:`, `file:`, `blob:` and every other non-`http(s)` scheme are rejected. The normalized URL string
is returned. Validation performs no DNS lookup, HTTP request, redirect, download or file access.

## 3. Input behavior

- **Create:** missing or `null` logo is accepted and stores `null`. A string must pass validation; an invalid or
  unapproved value returns `400 VALIDATION_FAILED` before any write.
- **Update:** omitted `logoUrl` preserves the stored value. Explicit `null` clears it. An invalid new value returns
  `400 VALIDATION_FAILED` before any write, so no partial update occurs. An unrelated valid update is allowed even
  when the stored logo is already invalid; the stored value is not rewritten.
- Rejected raw URL values are never logged or echoed in error details.

## 4. Output behavior

- **Company create/get/list/update responses:** a valid approved stored logo is returned normalized; a missing,
  invalid or unapproved stored logo is returned as `null`.
- **Admin list/detail responses:** `logoUrl` follows the same safe projection.
- **Store Search offer dealer logo:** `dealer.logoUrl` follows the same safe projection.
- The original database value is never changed and no cleanup job exists.

Future frontend consumers must render a placeholder when `logoUrl` is `null` (`ODR-ADMIN-13` item 8).

## 5. Production status

Production storage/CDN configuration remains an open deployment prerequisite. `ODR-ADMIN-13` does not select a
storage provider or approve any production hostname.
