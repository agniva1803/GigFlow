#!/usr/bin/env bash
# Read-only smoke test for a deployed GigFlow. It creates, changes and deletes nothing.
#
#   scripts/smoke.sh <api-origin> <web-origin>
#   scripts/smoke.sh https://gigflow-kn78.onrender.com https://gig-flow-nu-one.vercel.app
#
# Passing means these specific things are true. It does NOT prove the app works end to end
# (sign in, create a lead, ...) - do that by hand once after a deploy, or run the E2E suite against a staging copy.
set -u
API="${1:-}"; WEB="${2:-}"
if [ -z "$API" ] || [ -z "$WEB" ]; then echo "usage: $0 <api-origin> <web-origin>"; exit 2; fi
API="${API%/}"; WEB="${WEB%/}"
fail=0
ok()  { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=1; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 30 "$@"; }

# Render's free tier sleeps; the first request can take a minute.
echo "Waiting for $API/health (a sleeping free instance can take ~60 s) ..."
up=0
for _ in $(seq 1 12); do
  if [ "$(code "$API/health")" = "200" ]; then up=1; break; fi
  sleep 5
done
check "API /health returns 200" "[ $up = 1 ]"
[ $up = 1 ] || { echo "API is not up; stopping."; exit 1; }

check "/health says status ok" "curl -s --max-time 30 '$API/health' | grep -q '\"status\":\"ok\"'"
check "protected route needs a token (GET /api/auth/me -> 401)" "[ \"\$(code '$API/api/auth/me')\" = 401 ]"
check "lead list needs a token (GET /api/leads -> 401)" "[ \"\$(code '$API/api/leads')\" = 401 ]"
check "AI status needs a token (GET /api/ai/status -> 401)" "[ \"\$(code '$API/api/ai/status')\" = 401 ]"
check "wrong login is refused with 401 (creates nothing)" "[ \"\$(code -X POST -H 'Content-Type: application/json' -d '{\"email\":\"smoke@invalid.example\",\"password\":\"NotARealPass1\"}' '$API/api/auth/login')\" = 401 ]"
check "no admin seed route is exposed (POST /api/seed -> 404)" "[ \"\$(code -X POST '$API/api/seed')\" = 404 ]"

hdr_allowed="$(curl -s -D - -o /dev/null --max-time 30 -X OPTIONS -H "Origin: $WEB" -H 'Access-Control-Request-Method: GET' "$API/api/leads" | tr -d '\r' | grep -i '^access-control-allow-origin:' || true)"
hdr_evil="$(curl -s -D - -o /dev/null --max-time 30 -X OPTIONS -H 'Origin: https://evil.example' -H 'Access-Control-Request-Method: GET' "$API/api/leads" | tr -d '\r' | grep -i '^access-control-allow-origin:' || true)"
check "CORS allows the web app origin ($WEB)" "echo '$hdr_allowed' | grep -qi '$WEB'"
check "CORS does not allow another origin" "[ -z '$hdr_evil' ]"

headers="$(curl -s -D - -o /dev/null --max-time 30 "$API/health" | tr -d '\r')"
check "x-content-type-options: nosniff is set" "echo \"\$headers\" | grep -qi '^x-content-type-options: *nosniff'"
check "x-powered-by is not sent" "! echo \"\$headers\" | grep -qi '^x-powered-by'"
check "API docs are served (/api-docs.json is OpenAPI)" "curl -s --max-time 30 '$API/api-docs.json' | grep -q '\"openapi\"'"

check "web app serves its page" "curl -s --max-time 30 '$WEB/' | grep -qi '<div id=\"root\"'"
check "a deep link reloads the SPA (GET /leads -> 200, not 404)" "[ \"\$(code '$WEB/leads')\" = 200 ]"
webh="$(curl -s -D - -o /dev/null --max-time 30 "$WEB/" | tr -d '\r')"
check "web app sends a Content-Security-Policy that allows only its own scripts" "echo \"\$webh\" | grep -i '^content-security-policy:' | grep -q \"script-src 'self';\""
check "web app refuses to be framed (X-Frame-Options)" "echo \"\$webh\" | grep -qi '^x-frame-options: *deny'"
check "web app sends X-Content-Type-Options: nosniff" "echo \"\$webh\" | grep -qi '^x-content-type-options: *nosniff'"

echo
if [ $fail = 0 ]; then echo "All smoke checks passed."; else echo "Some smoke checks FAILED."; fi
exit $fail
