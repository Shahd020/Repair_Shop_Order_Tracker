#!/usr/bin/env bash
# Smoke test THROUGH API Gateway (URL from infra/.api-url, written by 07-api-gateway.sh).
# Rows that need a login run only when SEED_PASSWORD is set in your terminal:
#     read -s -p "Seed password: " SEED_PASSWORD; export SEED_PASSWORD; echo
#     bash infra/smoke-api.sh            # add  --patch <orderId>  to also test one status change
# The password and tokens are never printed.
# --patch <id> CHANGES DATA: moves that order one step forward (first allowed next status,
# never "cancelled") and checks that an event reached notification-queue.

set -uo pipefail
source "$(dirname "$0")/_lib.sh" >/dev/null || exit 1

API="$(cat "$(dirname "$0")/.api-url" 2>/dev/null)"
[[ -n "$API" ]] || { echo "ERROR: infra/.api-url missing — run infra/07-api-gateway.sh" >&2; exit 1; }
PATCH_ID=""; [[ "${1:-}" == "--patch" ]] && PATCH_ID="${2:-}"
QUEUE_URL="$FLOCI_ENDPOINT/000000000000/notification-queue"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
PASS=0; FAIL=0

# call METHOD PATH [token] [json-body-file] → sets STATUS and writes the body to $TMP/body
call() {
    local args=(-s -m 90 -o "$TMP/body" -w '%{http_code}' -X "$1" "$API$2")
    [[ -n "${3:-}" ]] && args+=(-H "Authorization: Bearer $3")
    [[ -n "${4:-}" ]] && args+=(-H 'Content-Type: application/json' --data-binary "@$4")
    [[ -n "${5:-}" ]] && args+=(-H "$5")
    STATUS=$(curl "${args[@]}" || echo 000)
}
field() { node -e 'try{const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const v=process.argv[2].split(".").reduce((o,k)=>o==null?o:o[k],j);process.stdout.write(v==null?"":String(v))}catch{}' "$TMP/body" "$1"; }
row() {  # request expected actual
    local r=FAIL; [[ "$2" == "$3" ]] && { r=PASS; ((PASS+=1)); } || ((FAIL+=1))
    printf '%-44s | %-20s | %-20s | %s\n' "$1" "$2" "$3" "$r"
}
skip() { printf '%-44s | %-20s | %-20s | %s\n' "$1" "$2" "-" "SKIPPED (no SEED_PASSWORD)"; }
queue_count() { awsl sqs get-queue-attributes --queue-url "$QUEUE_URL" --attribute-names ApproximateNumberOfMessages \
    --query 'Attributes.ApproximateNumberOfMessages' --output text; }

echo "API: $API"
printf '%-44s | %-20s | %-20s | %s\n' "Request" "Expected" "Actual" "Result"

call GET /api/orders
row "GET /api/orders (no token)" "401 UNAUTHORIZED" "$STATUS $(field error.code)"

call GET "/api/tracking/RS-3MX8TQ?phone=9999" "" "" "X-Turnstile-Token: XXXX.DUMMY.TOKEN.XXXX"
row "GET /api/tracking/RS-3MX8TQ?phone=9999" "404 NOT_FOUND" "$STATUS $(field error.code)"

STATUS=$(curl -s -m 90 -o /dev/null -w '%{http_code}' -X OPTIONS "$API/api/orders" \
    -H 'Origin: http://localhost:5500' -H 'Access-Control-Request-Method: GET' || echo 000)
row "OPTIONS /api/orders (CORS preflight)" "200" "$STATUS"

if [[ -z "${SEED_PASSWORD:-}" ]]; then
    for r in "POST /api/auth/login|200 + token" "GET /api/orders|200" "GET /api/orders/3|200" "GET /api/technicians|200"; do
        skip "${r%%|*}" "${r##*|}"
    done
else
    node -e 'process.stdout.write(JSON.stringify({ email: "admin@repairshop.test", password: process.env.SEED_PASSWORD }))' > "$TMP/login.json"
    call POST /api/auth/login "" "$TMP/login.json"
    TOKEN="$(field token)"
    row "POST /api/auth/login" "200 + token" "$STATUS$([[ -n "$TOKEN" ]] && echo ' + token')"
    call GET /api/orders "$TOKEN";      row "GET /api/orders" "200" "$STATUS"
    call GET /api/orders/3 "$TOKEN";    row "GET /api/orders/3" "200" "$STATUS"
    call GET /api/technicians "$TOKEN"; row "GET /api/technicians" "200" "$STATUS"

    if [[ -n "$PATCH_ID" ]]; then
        call GET "/api/orders/$PATCH_ID" "$TOKEN"
        NEXT=$(node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write((j.nextStatuses||[]).find(s=>s!=="cancelled")||"")' "$TMP/body" 2>/dev/null)
        if [[ -z "$NEXT" ]]; then
            row "PATCH /api/orders/$PATCH_ID/status" "200" "no next step"
        else
            BEFORE=$(queue_count)
            printf '{"status":"%s"}' "$NEXT" > "$TMP/patch.json"
            call PATCH "/api/orders/$PATCH_ID/status" "$TOKEN" "$TMP/patch.json"
            row "PATCH /api/orders/$PATCH_ID/status → $NEXT" "200 published" "$STATUS $([[ "$(field eventPublished)" == true ]] && echo published)"
            sleep 3
            AFTER=$(queue_count)
            row "notification-queue messages (before $BEFORE)" "more than $BEFORE" "$([[ "$AFTER" -gt "$BEFORE" ]] && echo "more than $BEFORE" || echo "$AFTER")"
        fi
    fi
fi
echo "Passed: $PASS  Failed: $FAIL"
[[ "$FAIL" -eq 0 ]]
