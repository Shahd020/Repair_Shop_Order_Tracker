#!/usr/bin/env bash
# HTTP API "repair-shop-api" on Floci (create or reuse) → Lambda proxy integrations (payload 2.0),
# one route per path prefix, $default stage with auto-deploy. Safe to run again.
#   repair-shop-orders       ANY /api/auth/{proxy+}, /api/orders, /api/orders/{proxy+}
#   repair-shop-portal       ANY /api/tracking/{proxy+}, /api/notifications, /api/notifications/{proxy+}
#   repair-shop-technicians  ANY /api/technicians(+/{proxy+}), /api/assignments(+/{proxy+})
# No API Gateway CORS on purpose: OPTIONS preflights reach Express, where shared/cors.js answers
# them with the ALLOWED_ORIGINS allow-list (two CORS layers would conflict).
# The invoke URL is found by TRYING the known URL styles (GET /api/orders → expect 401) and saved
# to infra/.api-url (git-ignored).
# Run 06-lambdas.sh first.

set -euo pipefail
export MSYS_NO_PATHCONV=1   # Git Bash: don't turn "/api/..." arguments into Windows paths

source "$(dirname "$0")/_lib.sh" || exit 1

API_NAME="repair-shop-api"
ACCOUNT="000000000000"
REGION="${AWS_REGION:-us-east-1}"
URL_FILE="$(dirname "$0")/.api-url"

declare -A ROUTES=(
    ["repair-shop-orders"]="/api/auth/{proxy+} /api/orders /api/orders/{proxy+}"
    ["repair-shop-portal"]="/api/tracking/{proxy+} /api/notifications /api/notifications/{proxy+}"
    ["repair-shop-technicians"]="/api/technicians /api/technicians/{proxy+} /api/assignments /api/assignments/{proxy+}"
)

# ---------- 1. the API ----------
API_ID=$(awsl apigatewayv2 get-apis --query "Items[?Name=='$API_NAME'].ApiId | [0]" --output text)
if [[ -z "$API_ID" || "$API_ID" == "None" ]]; then
    API_ID=$(awsl apigatewayv2 create-api --name "$API_NAME" --protocol-type HTTP \
        --query ApiId --output text)
    echo "API $API_NAME: created ($API_ID)"
else
    echo "API $API_NAME: exists ($API_ID)"
fi

# ---------- 2. integrations + routes + invoke permission, per Lambda ----------
for FN in repair-shop-orders repair-shop-portal repair-shop-technicians; do
    FN_ARN="arn:aws:lambda:$REGION:$ACCOUNT:function:$FN"
    awsl lambda get-function --function-name "$FN" >/dev/null 2>&1 \
        || { echo "ERROR: Lambda $FN not found — run infra/06-lambdas.sh first." >&2; exit 1; }

    INT_ID=$(awsl apigatewayv2 get-integrations --api-id "$API_ID" \
        --query "Items[?IntegrationUri=='$FN_ARN'].IntegrationId | [0]" --output text)
    if [[ -z "$INT_ID" || "$INT_ID" == "None" ]]; then
        INT_ID=$(awsl apigatewayv2 create-integration --api-id "$API_ID" \
            --integration-type AWS_PROXY --integration-uri "$FN_ARN" \
            --payload-format-version 2.0 --query IntegrationId --output text)
        echo "  integration → $FN: created"
    fi

    for P in ${ROUTES[$FN]}; do
        KEY="ANY $P"
        ROUTE_ID=$(awsl apigatewayv2 get-routes --api-id "$API_ID" \
            --query "Items[?RouteKey=='$KEY'].RouteId | [0]" --output text)
        if [[ -z "$ROUTE_ID" || "$ROUTE_ID" == "None" ]]; then
            awsl apigatewayv2 create-route --api-id "$API_ID" --route-key "$KEY" \
                --target "integrations/$INT_ID" >/dev/null
            echo "  route $KEY → $FN: created"
        else
            awsl apigatewayv2 update-route --api-id "$API_ID" --route-id "$ROUTE_ID" \
                --target "integrations/$INT_ID" >/dev/null
            echo "  route $KEY → $FN: ok"
        fi
    done

    SID="apigw-$API_ID"
    if ! awsl lambda get-policy --function-name "$FN" --query Policy --output text 2>/dev/null | grep -q "\"$SID\""; then
        awsl lambda add-permission --function-name "$FN" --statement-id "$SID" \
            --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
            --source-arn "arn:aws:execute-api:$REGION:$ACCOUNT:$API_ID/*/*" >/dev/null
        echo "  permission API Gateway → $FN: added"
    fi
done

# ---------- 3. $default stage, auto-deploy ----------
if ! awsl apigatewayv2 get-stage --api-id "$API_ID" --stage-name '$default' >/dev/null 2>&1; then
    awsl apigatewayv2 create-stage --api-id "$API_ID" --stage-name '$default' --auto-deploy >/dev/null
    echo "Stage \$default: created (auto-deploy)"
else
    echo "Stage \$default: exists"
fi

# ---------- 4. find the real invoke URL (try, don't guess) ----------
CANDIDATES=(
    "$FLOCI_ENDPOINT/restapis/$API_ID/\$default/_user_request_"   # Floci 2.5.0 path style (no DNS needed)
    "http://$API_ID.execute-api.localhost.floci.io:4566"             # Floci host style (also works)
    "$FLOCI_ENDPOINT/execute-api/$API_ID"
    "$FLOCI_ENDPOINT/_aws/execute-api/$API_ID"
    "http://$API_ID.execute-api.localhost:4566"
)
API_URL=""
for BASE in "${CANDIDATES[@]}"; do
    BODY=$(curl -s -m 60 "$BASE/api/orders" || true)
    if [[ "$BODY" == *'"UNAUTHORIZED"'* ]]; then API_URL="$BASE"; break; fi
done
if [[ -z "$API_URL" ]]; then
    echo "ERROR: API created, but none of the known URL styles answered. Tried:" >&2
    printf '  %s/api/orders\n' "${CANDIDATES[@]}" >&2
    exit 1
fi
printf '%s\n' "$API_URL" > "$URL_FILE"
echo "API URL: $API_URL   (saved to infra/.api-url)"
