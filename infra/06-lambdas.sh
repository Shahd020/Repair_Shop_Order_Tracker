#!/usr/bin/env bash
# Packages and deploys the Lambdas on Floci (create if missing, update if it exists).
#   repair-shop-orders / repair-shop-portal / repair-shop-technicians   (Express apps, lambda.js)
#   repair-shop-send-notification / -stats-calculator / -pickup-reminders (workers, only if built)
# Zip layout keeps the repo structure, so  require('../shared/...')  still works:
#     orders-service/...   shared/...      → handler  orders-service/lambda.handler
# Each Lambda gets its own IAM role. Policy: infra/iam/<function-name>.json if it exists,
# otherwise a minimal built-in policy (a WARNING is printed).
# Only non-secret env vars: SECRETS_ID, AWS_ENDPOINT_URL, NODE_ENV. Everything else comes from
# the secret repair-shop/config (run 04-secrets.sh first). AWS_REGION is set by Lambda itself
# (it is a reserved name in real AWS, so we don't set it).
# Needs Git Bash on Windows (uses Windows' built-in tar.exe to make .zip files).

set -euo pipefail

source "$(dirname "$0")/_lib.sh" || exit 1

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ACCOUNT="000000000000"
REGION="${AWS_REGION:-us-east-1}"
SECRET_NAME="repair-shop/config"
LAMBDA_ENDPOINT="http://localhost.floci.io:4566"   # how a Lambda container reaches Floci
ENV_VARS="Variables={SECRETS_ID=$SECRET_NAME,AWS_ENDPOINT_URL=$LAMBDA_ENDPOINT,NODE_ENV=production}"

ZIP_TOOL="/c/Windows/System32/tar.exe"             # bsdtar: "-a" + ".zip" = zip format
[[ -x "$ZIP_TOOL" ]] || { echo "ERROR: $ZIP_TOOL not found (needs Windows 10+)." >&2; exit 1; }

awsl secretsmanager describe-secret --secret-id "$SECRET_NAME" >/dev/null 2>&1 \
    || { echo "ERROR: secret $SECRET_NAME not found — run infra/04-secrets.sh first." >&2; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

win() { command -v cygpath >/dev/null 2>&1 && cygpath -w "$1" || echo "$1"; }

# ---------- least-privilege fallback policies (used only if infra/iam/<name>.json is missing) ----------
fallback_policy() {   # $1 = function name → prints policy JSON
    node -e '
const [name, acct, region, secret] = process.argv.slice(1);
const arn = (svc, res) => `arn:aws:${svc}:${region}:${acct}:${res}`;
const s = [
  { Effect: "Allow", Action: ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"], Resource: arn("logs", "*") },
  { Effect: "Allow", Action: ["secretsmanager:GetSecretValue"], Resource: arn("secretsmanager", `secret:${secret}*`) },
];
const topic = { Effect: "Allow", Action: ["sns:Publish"], Resource: arn("sns", "order-events") };
if (name === "repair-shop-orders") s.push(topic);
if (name === "repair-shop-portal") s.push(topic,
  { Effect: "Allow", Action: ["sqs:SendMessage"], Resource: arn("sqs", "notification-queue") },
  { Effect: "Allow", Action: ["dynamodb:UpdateItem"], Resource: arn("dynamodb", "table/rate-limits") },
  { Effect: "Allow", Action: ["s3:GetObject"], Resource: "arn:aws:s3:::device-photos/*" });
if (name === "repair-shop-technicians") s.push(
  { Effect: "Allow", Action: ["dynamodb:GetItem", "dynamodb:Scan"], Resource: arn("dynamodb", "table/technician-stats") });
process.stdout.write(JSON.stringify({ Version: "2012-10-17", Statement: s }));
' "$1" "$ACCOUNT" "$REGION" "$SECRET_NAME"
}

ensure_role() {   # $1 = function name → creates/updates role "<name>-role" with its policy
    local name="$1" role="$1-role" policy_file="$ROOT/infra/iam/$1.json"
    local trust="$WORK/trust.json" policy="$WORK/policy-$1.json"
    printf '%s' '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' > "$trust"
    if [[ -f "$policy_file" ]]; then
        cp "$policy_file" "$policy"
    else
        echo "  WARNING: infra/iam/$name.json not found — using the built-in minimal policy" >&2
        fallback_policy "$name" > "$policy"
    fi
    if ! awsl iam get-role --role-name "$role" >/dev/null 2>&1; then
        awsl iam create-role --role-name "$role" \
            --assume-role-policy-document "file://$(win "$trust")" >/dev/null
        echo "  IAM role $role: created"
    else
        echo "  IAM role $role: exists"
    fi
    awsl iam put-role-policy --role-name "$role" --policy-name "$name-policy" \
        --policy-document "file://$(win "$policy")" >/dev/null
}

wait_ready() {   # $1 = function name: wait until the create/update has finished
    local i state
    for i in $(seq 1 60); do
        state=$(awsl lambda get-function-configuration --function-name "$1" \
            --query '[State, LastUpdateStatus]' --output text 2>/dev/null || echo "Pending")
        [[ "$state" == *Failed* ]] && { echo "ERROR: $1 is in state: $state" >&2; return 1; }
        [[ "$state" != *Pending* && "$state" != *InProgress* ]] && return 0
        sleep 2
    done
    echo "ERROR: $1 not ready after 120 s" >&2; return 1
}

# $1 = function name, $2 = folder under ROOT (e.g. services/orders-service), $3 = handler file
deploy() {
    local name="$1" src="$ROOT/$2" folder; folder="$(basename "$2")"
    local stage="$WORK/$name" zip="$WORK/$name.zip"
    echo "$name"

    # 1. Stage: the code + its node_modules + shared/ (tests, scripts, .env never included)
    mkdir -p "$stage"
    cp -r "$src" "$stage/$folder"
    cp -r "$ROOT/services/shared" "$stage/shared"
    rm -rf "$stage/$folder/test" "$stage/shared/test" "$stage/shared/scripts" "$stage"/*/.env
    ( cd "$src" && npm ls --omit=dev >/dev/null 2>&1 ) \
        || echo "  WARNING: $2 node_modules incomplete — run npm install there" >&2

    # 2. Zip it (Windows tar.exe needs a Windows path for the output file)
    ( cd "$stage" && "$ZIP_TOOL" -a -c -f "$(win "$zip")" "$folder" shared )
    echo "  package: $(( $(stat -c %s "$zip") / 1024 / 1024 )) MB"

    # 3. Role, then create or update the function
    ensure_role "$name"
    local role_arn="arn:aws:iam::$ACCOUNT:role/$name-role"
    if awsl lambda get-function --function-name "$name" >/dev/null 2>&1; then
        awsl lambda update-function-code --cli-read-timeout 300 --function-name "$name" \
            --zip-file "fileb://$(win "$zip")" >/dev/null
        wait_ready "$name"
        awsl lambda update-function-configuration --function-name "$name" \
            --runtime nodejs20.x --handler "$folder/$3.handler" --role "$role_arn" \
            --timeout 30 --memory-size 512 --environment "$ENV_VARS" >/dev/null
        echo "  Lambda $name: updated"
    else
        awsl lambda create-function --cli-read-timeout 300 --function-name "$name" \
            --runtime nodejs20.x --handler "$folder/$3.handler" --role "$role_arn" \
            --timeout 30 --memory-size 512 --environment "$ENV_VARS" \
            --zip-file "fileb://$(win "$zip")" >/dev/null
        echo "  Lambda $name: created"
    fi
    wait_ready "$name"
}

# ---------- the three Express services ----------
deploy repair-shop-orders      services/orders-service      lambda
deploy repair-shop-portal      services/portal-service      lambda
deploy repair-shop-technicians services/technicians-service lambda

# ---------- workers: deployed only when they have code with a handler ----------
for W in send-notification stats-calculator pickup-reminders; do
    F="$ROOT/workers/$W/index.js"
    if [[ -s "$F" ]] && grep -q "handler" "$F"; then
        deploy "repair-shop-$W" "workers/$W" index
    else
        echo "repair-shop-$W: SKIPPED (not built yet)"
    fi
done

echo "Done. List: source infra/_lib.sh && awsl lambda list-functions --query 'Functions[].FunctionName'"
