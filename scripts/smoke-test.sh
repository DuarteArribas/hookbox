#!/usr/bin/env bash
# Smoke test (ADR-0012): the deployed environment does its main job.
# Creates a bin, captures a request, reads it back through the page API, checks
# the site answers with its security headers, then deletes the bin.
# Plain HTTPS: no AWS credentials needed. Exits non-zero on the first failure.
#
# Usage: scripts/smoke-test.sh <api_url> <site_url>
#        e.g. "$(terraform -chdir=infra/envs/dev output -raw api_url)"
set -euo pipefail

api="${1:?usage: smoke-test.sh <api_url> <site_url>}"
site="${2:?usage: smoke-test.sh <api_url> <site_url>}"
api="${api%/}/"

fail() {
  echo "SMOKE TEST FAILED: $*" >&2
  exit 1
}

# A value from a JSON document on stdin.
json() { python3 -c 'import json, sys; print(json.load(sys.stdin)[sys.argv[1]])' "$1"; }

# --fail-with-body: on an error status, print the API's problem details too.
curl() { command curl -sS --fail-with-body "$@"; }

key="$(python3 -c 'import uuid; print(uuid.uuid4())')" # the API requires a UUID
created="$(curl -X POST -H "idempotency-key: $key" "${api}bins")" || fail "creating a bin"
bin_id="$(json binId <<<"$created")"
view_token="$(json viewToken <<<"$created")"
capture_url="$(json captureUrl <<<"$created")"
auth="authorization: Bearer $view_token"
trap 'curl -o /dev/null -X DELETE -H "$auth" "${api}bins/${bin_id}" || true' EXIT
echo "bin $bin_id created"

curl -o /dev/null -X POST -H "content-type: application/json" \
  -d "{\"smoke\": \"$key\"}" "${capture_url}/smoke" || fail "capturing a request"
echo "request captured"

listed="$(curl -H "$auth" "${api}bins/${bin_id}/requests?limit=100")" || fail "listing requests"
python3 -c 'import json, sys; sys.exit(0 if any(i["path"] == "/smoke" for i in json.load(sys.stdin)["items"]) else 1)' \
  <<<"$listed" || fail "the captured request isn't in the list"
echo "request read back"

headers="$(curl -I "${site%/}/")" || fail "loading the site"
grep -qi '^content-security-policy:' <<<"$headers" || fail "the site has no Content-Security-Policy"
echo "site up, with its security headers"

echo "smoke test passed"
