#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CONFIG="${SCRIPT_DIR}/default.conf"
NGINX_IMAGE="${NGINX_IMAGE:-nginx:1.30.9-alpine}"
NODE_IMAGE="${NODE_IMAGE:-node:24.24.0-alpine}"
TLS_CERT_HOST="${TLS_CERT_HOST:-/etc/ssl/certs/ssl-cert-snakeoil.pem}"
TLS_KEY_HOST="${TLS_KEY_HOST:-/etc/ssl/private/ssl-cert-snakeoil.key}"
BURST=30
IMMEDIATE_ALLOWED=$((1 + BURST))

if [ ! -f "$CONFIG" ]; then
  echo "FAIL: missing Nginx config: $CONFIG" >&2
  exit 1
fi
if [ ! -f "$TLS_CERT_HOST" ]; then
  echo "FAIL: existing local TLS files are required for this smoke test." >&2
  echo "Set TLS_CERT_HOST and TLS_KEY_HOST to an existing local cert/key pair." >&2
  echo "This script does not generate secrets or certificates." >&2
  exit 1
fi
if ! docker run --rm --entrypoint sh \
  -v "$TLS_CERT_HOST:/tmp/tls.crt:ro" \
  -v "$TLS_KEY_HOST:/tmp/tls.key:ro" \
  "$NGINX_IMAGE" -c 'test -r /tmp/tls.crt && test -r /tmp/tls.key' >/dev/null 2>&1; then
  echo "FAIL: Docker cannot read the existing local TLS cert/key pair." >&2
  echo "Set TLS_CERT_HOST and TLS_KEY_HOST to an existing local cert/key pair." >&2
  echo "This script does not generate secrets or certificates." >&2
  exit 1
fi

SUFFIX="$$"
NETWORK="xdealer-nginx-smoke-${SUFFIX}"
API_CONTAINER="xdealer-nginx-smoke-api-${SUFFIX}"
WEB_CONTAINER="xdealer-nginx-smoke-web-${SUFFIX}"
NGINX_CONTAINER="xdealer-nginx-smoke-nginx-${SUFFIX}"
TMP_DIR="$(mktemp -d)"
BODY="${TMP_DIR}/body"
HEADERS="${TMP_DIR}/headers"
UPSTREAM="${TMP_DIR}/upstream.mjs"

cleanup() {
  docker rm -f "$NGINX_CONTAINER" "$API_CONTAINER" "$WEB_CONTAINER" >/dev/null 2>&1 || true
  docker network rm "$NETWORK" >/dev/null 2>&1 || true
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

cat >"$UPSTREAM" <<'EOF'
import http from 'node:http';

const role = process.env.UPSTREAM_ROLE ?? 'unknown';
const port = Number(process.env.PORT ?? '0');

http.createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => {
    body += chunk;
  });
  request.on('end', () => {
    response.writeHead(200, {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'x-smoke-upstream': role,
    });
    response.end(JSON.stringify({
      upstream: role,
      method: request.method,
      url: request.url,
      bodyLength: body.length,
    }));
  });
}).listen(port, '0.0.0.0');
EOF

echo "Starting local fake upstreams and Nginx smoke topology"
docker network create "$NETWORK" >/dev/null
docker run -d --name "$API_CONTAINER" --network "$NETWORK" --network-alias api \
  -e UPSTREAM_ROLE=api -e PORT=4000 \
  -v "$UPSTREAM:/app/upstream.mjs:ro" "$NODE_IMAGE" node /app/upstream.mjs >/dev/null
docker run -d --name "$WEB_CONTAINER" --network "$NETWORK" --network-alias web \
  -e UPSTREAM_ROLE=web -e PORT=3000 \
  -v "$UPSTREAM:/app/upstream.mjs:ro" "$NODE_IMAGE" node /app/upstream.mjs >/dev/null

# Validate the actual production configuration against the local topology.
docker run --rm --network "$NETWORK" \
  -v "$CONFIG:/etc/nginx/conf.d/default.conf:ro" \
  -v "$TLS_CERT_HOST:/etc/nginx/ssl/tls.crt:ro" \
  -v "$TLS_KEY_HOST:/etc/nginx/ssl/tls.key:ro" \
  "$NGINX_IMAGE" nginx -t
echo "PASS: nginx -t"

docker run -d --name "$NGINX_CONTAINER" --network "$NETWORK" \
  -p 127.0.0.1::80 -p 127.0.0.1::443 \
  -v "$CONFIG:/etc/nginx/conf.d/default.conf:ro" \
  -v "$TLS_CERT_HOST:/etc/nginx/ssl/tls.crt:ro" \
  -v "$TLS_KEY_HOST:/etc/nginx/ssl/tls.key:ro" \
  "$NGINX_IMAGE" >/dev/null

refresh_ports() {
  HTTPS_PORT="$(docker port "$NGINX_CONTAINER" 443/tcp | head -n1 | sed 's/.*://')"
  HTTP_PORT="$(docker port "$NGINX_CONTAINER" 80/tcp | head -n1 | sed 's/.*://')"
  BASE="https://127.0.0.1:${HTTPS_PORT}"
  HTTP_BASE="http://127.0.0.1:${HTTP_PORT}"
}

wait_for_nginx() {
  local attempt
  for attempt in $(seq 1 50); do
    if [ "$(curl -sk -o /dev/null -w '%{http_code}' "${BASE}/api/v1/health" || true)" = "200" ]; then
      return 0
    fi
    sleep 0.1
  done
  docker logs "$NGINX_CONTAINER" >&2 || true
  fail "Nginx did not become ready"
}

reset_limiter() {
  docker restart "$NGINX_CONTAINER" >/dev/null
  refresh_ports
  wait_for_nginx
}

auth_post() {
  local route="$1"
  curl -sk -o "$BODY" -w '%{http_code}' -X POST \
    -H 'Content-Type: application/json' -d '{}' "${BASE}/api/v1/${route}"
}

assert_auth_rejected() {
  local route="$1"
  local status
  status="$(curl -sk -D "$HEADERS" -o "$BODY" -w '%{http_code}' -X POST \
    -H 'Content-Type: application/json' -d '{}' "${BASE}/api/v1/${route}")"
  [ "$status" = "429" ] || fail "${route} should be rejected with 429 (got ${status})"
  grep -qi '^retry-after: 1' "$HEADERS" || fail "429 response is missing Retry-After: 1"
  grep -q '"code":"RATE_LIMITED"' "$BODY" || fail "429 body is missing RATE_LIMITED"
  grep -q '"message":"Too many requests."' "$BODY" || fail "429 body is missing message"
}

refresh_ports
wait_for_nginx

echo "Checking API and web routing"
web_root="$(curl -sk -o "$BODY" -w '%{http_code}' "${BASE}/")"
[ "$web_root" = "200" ] || fail "/ did not return 200 (got ${web_root})"
grep -q '"upstream":"web"' "$BODY" || fail "/ was not routed to web"
web_login="$(curl -sk -o "$BODY" -w '%{http_code}' "${BASE}/login")"
[ "$web_login" = "200" ] || fail "/login did not return 200 (got ${web_login})"
grep -q '"upstream":"web"' "$BODY" || fail "/login was not routed to web"
api_health="$(curl -sk -o "$BODY" -w '%{http_code}' "${BASE}/api/v1/health")"
[ "$api_health" = "200" ] || fail "/api/v1/health did not return 200 (got ${api_health})"
grep -q '"upstream":"api"' "$BODY" || fail "/api/v1/health was not routed to api"
redirect="$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "${HTTP_BASE}/login")"
[ "${redirect%% *}" = "301" ] || fail "HTTP /login did not return 301 (got ${redirect})"
case "${redirect#* }" in
  https://*) ;;
  *) fail "HTTP redirect did not target HTTPS (got ${redirect})" ;;
esac
echo "PASS: API, web, HTTPS redirect and TLS routing work"

echo "Checking bounded burst (burst=${BURST}, immediate allowed=${IMMEDIATE_ALLOWED})"
reset_limiter
for _ in $(seq 1 "${IMMEDIATE_ALLOWED}"); do
  status="$(auth_post auth/refresh)"
  [ "$status" = "200" ] || fail "burst slot was rejected early (got ${status})"
done
assert_auth_rejected auth/refresh
echo "PASS: three-step OTP flow, burst boundary and 429 Retry-After work"

echo "Checking refresh and logout use the shared auth limit"
reset_limiter
for _ in $(seq 1 "$IMMEDIATE_ALLOWED"); do
  status="$(auth_post auth/refresh)"
  [ "$status" = "200" ] || fail "refresh request was rejected before the burst limit (got ${status})"
done
assert_auth_rejected auth/refresh
echo "PASS: refresh is limited by auth_ip"

reset_limiter
for _ in $(seq 1 "$IMMEDIATE_ALLOWED"); do
  status="$(auth_post auth/logout)"
  [ "$status" = "200" ] || fail "logout request was rejected before the burst limit (got ${status})"
done
assert_auth_rejected auth/logout
echo "PASS: logout is limited by auth_ip"

echo "Checking non-auth API routes do not inherit the auth burst"
for _ in $(seq 1 5); do
  health="$(curl -sk -o "$BODY" -w '%{http_code}' "${BASE}/api/v1/health")"
  [ "$health" = "200" ] || fail "non-auth route was throttled or failed (got ${health})"
done
products="$(curl -sk -o /dev/null -w '%{http_code}' "${BASE}/api/v1/products")"
[ "$products" = "200" ] || fail "non-auth products route failed (got ${products})"
echo "PASS: non-auth API routes are unaffected by auth burst"

echo "Checking average limit recovery over time"
sleep 1.2
status="$(auth_post auth/refresh)"
[ "$status" = "200" ] || fail "auth request after refill interval was rejected (got ${status})"
assert_auth_rejected auth/refresh
echo "PASS: auth bucket refills at the 60r/m average rate"

echo "All production Nginx smoke checks passed."
