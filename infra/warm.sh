#!/usr/bin/env bash
# Warms the three service Lambdas (orders, portal, technicians) by calling each once through
# API Gateway, so the first real request doesn't pay the 20-35 s cold start. Run it before a demo.
# Usage: bash infra/warm.sh [API base URL]   (default: infra/.api-url, written by 07-api-gateway.sh)
# Each call is a harmless request that only needs the service to answer (401 / 404 is fine).
set -uo pipefail

URL_FILE="$(dirname "$0")/.api-url"
BASE="${1:-}"
if [[ -z "$BASE" && -f "$URL_FILE" ]]; then BASE="$(tr -d '\r\n' < "$URL_FILE")"; fi
if [[ -z "$BASE" ]]; then
    echo "ERROR: no API URL. Run infra/07-api-gateway.sh first, or pass the URL as an argument." >&2
    exit 1
fi

# service | path (GET without a token -> 401; portal uses notifications so the tracking rate limit is untouched)
CALLS=(
    "orders|/api/orders"
    "portal|/api/notifications"
    "technicians|/api/technicians"
)

FAILED=0
for call in "${CALLS[@]}"; do
    name="${call%%|*}"; path="${call#*|}"
    # Up to 90 s: a cold start can take 35 s, and Floci may queue the first call.
    result="$(curl -s -o /dev/null -m 90 -w '%{http_code} %{time_total}' "$BASE$path")"
    code="${result%% *}"; secs="${result#* }"
    if [[ "$code" =~ ^(200|401|403|404)$ ]]; then
        printf '%-12s warm   (HTTP %s in %.1f s)\n' "$name" "$code" "$secs"
    else
        printf '%-12s FAILED (HTTP %s after %.1f s)\n' "$name" "${code:-none}" "$secs"
        FAILED=1
    fi
done
exit "$FAILED"
