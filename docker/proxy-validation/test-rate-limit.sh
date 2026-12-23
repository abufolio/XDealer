#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

PORT="$(docker compose port nginx 80 | cut -d: -f2)"
BASE="http://127.0.0.1:${PORT}"

fail() { echo "FAIL: $*" >&2; exit 1; }

echo "Nginx auth rate-limit integration checks (port ${PORT})"

# Reset the in-memory limiter before each scenario.
reset_limiter() {
  docker compose restart nginx >/dev/null
  sleep 2
  PORT="$(docker compose port nginx 80 | cut -d: -f2)"
  BASE="http://127.0.0.1:${PORT}"
}

# 1. Proxy identity is still measured through Nginx.
probe="$(curl -s "${BASE}/proxy-probe")"
echo "${probe}" | grep -q '"socketRemoteAddress":"172.18.0.3"' || fail "proxy probe socket peer"
echo "PASS: proxy peer and req.ip measured"

# 2. Requests below the approved limit are not throttled.
reset_limiter
s1="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "${BASE}/api/v1/auth/refresh")"
[ "${s1}" != "429" ] || fail "first spaced request throttled"
sleep 1.2
s2="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "${BASE}/api/v1/auth/refresh")"
[ "${s2}" != "429" ] || fail "second spaced request throttled"
echo "PASS: below-limit requests are not throttled (${s1}, ${s2})"

# 3. Excess requests return 429 with the approved envelope and Retry-After.
reset_limiter
for _ in $(seq 1 32); do
  curl -s -o /dev/null -X POST -H 'Content-Type: application/json' -d '{}' "${BASE}/api/v1/auth/refresh" || true
done
headers="$(curl -s -D - -o /tmp/xdealer-rate-body -X POST -H 'Content-Type: application/json' -d '{}' "${BASE}/api/v1/auth/refresh")"
echo "${headers}" | grep -q '^HTTP/.* 429 ' || fail "excess request not 429"
retry_after="$(printf '%s\n' "${headers}" | awk 'tolower($1)=="retry-after:" {gsub(/\r/,"",$2); print $2}')"
[ "${retry_after}" = "1" ] || fail "Retry-After is not 1 second (got '${retry_after}')"
grep -q '"code":"RATE_LIMITED"' /tmp/xdealer-rate-body || fail "429 body missing RATE_LIMITED"
grep -q '"message":"Too many requests."' /tmp/xdealer-rate-body || fail "429 body missing message"
echo "PASS: excess request returns 429, Retry-After=1, RATE_LIMITED envelope"

# 4. Forged X-Forwarded-For cannot change the rate-limit key.
reset_limiter
for _ in $(seq 1 32); do
  curl -s -o /dev/null -H 'X-Forwarded-For: 1.2.3.4' -X POST -H 'Content-Type: application/json' -d '{}' "${BASE}/api/v1/auth/refresh" || true
done
second="$(curl -s -o /dev/null -w '%{http_code}' -H 'X-Forwarded-For: 5.6.7.8' -X POST -H 'Content-Type: application/json' -d '{}' "${BASE}/api/v1/auth/refresh")"
[ "${second}" = "429" ] || fail "forged X-Forwarded-For bypassed the limiter (${second})"
echo "PASS: forged X-Forwarded-For is ignored by the limiter"

# 5. Non-auth routes are not throttled by the auth limiter.
# (Use a fresh limiter and exhaust auth first.)
reset_limiter
for _ in $(seq 1 32); do
  curl -s -o /dev/null -X POST -H 'Content-Type: application/json' -d '{}' "${BASE}/api/v1/auth/refresh" || true
done
health="$(curl -s -o /dev/null -w '%{http_code}' "${BASE}/api/v1/health")"
[ "${health}" = "200" ] || fail "health throttled or unavailable (${health})"
echo "PASS: non-auth route remains available (${health})"

# 6. CORS exposes Retry-After to browsers for the validation origin.
cors_headers="$(curl -s -D - -o /dev/null -H 'Origin: http://127.0.0.1:3000' -X POST -H 'Content-Type: application/json' -d '{}' "${BASE}/api/v1/auth/refresh")"
echo "${cors_headers}" | grep -qi '^Access-Control-Expose-Headers:.*Retry-After' || fail "Retry-After not exposed to CORS"
echo "PASS: Retry-After is CORS-exposed"

echo "All Nginx auth rate-limit checks passed."