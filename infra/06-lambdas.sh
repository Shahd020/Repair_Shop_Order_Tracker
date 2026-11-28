#!/usr/bin/env bash
# Packages and deploys the Lambdas on Floci (workers only once built), then wires the SQS trigger and the daily schedules.
# Usage: bash infra/06-lambdas.sh [--only <function> | --wiring-only]
# Needs Git Bash on Windows (uses the built-in tar.exe to make .zip files).

set -euo pipefail

source "$(dirname "$0")/_lib.sh" || exit 1

# Floci is slow with big uploads and sometimes never replies, so every call gets a timeout.
READ_TIMEOUT=60
export AWS_MAX_ATTEMPTS=2
UPLOAD_MAX_WAIT="${UPLOAD_MAX_WAIT:-600}"
awsl() { aws --endpoint-url="$FLOCI_ENDPOINT" --cli-connect-timeout 10 --cli-read-timeout "$READ_TIMEOUT" "$@"; }

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ACCOUNT="000000000000"
REGION="${AWS_REGION:-us-east-1}"
SECRET_NAME="repair-shop/config"
# how a Lambda container reaches Floci
LAMBDA_ENDPOINT="http://localhost.floci.io:4566"
ENV_VARS="Variables={SECRETS_ID=$SECRET_NAME,AWS_ENDPOINT_URL=$LAMBDA_ENDPOINT,NODE_ENV=production}"

ZIP_TOOL="/c/Windows/System32/tar.exe"
[[ -x "$ZIP_TOOL" ]] || { echo "ERROR: $ZIP_TOOL not found (needs Windows 10+)." >&2; exit 1; }

awsl secretsmanager describe-secret --secret-id "$SECRET_NAME" >/dev/null 2>&1 \
    || { echo "ERROR: secret $SECRET_NAME not found - run infra/04-secrets.sh first." >&2; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

win() { command -v cygpath >/dev/null 2>&1 && cygpath -w "$1" || echo "$1"; }

# Creates the role "<name>-role" if needed and attaches infra/iam/<name>.json to it.
ensure_role() {
    local name="$1" role="$1-role" policy_file="$ROOT/infra/iam/$1.json"
    local trust="$WORK/trust.json"
    [[ -f "$policy_file" ]] || { echo "ERROR: infra/iam/$name.json not found." >&2; exit 1; }
    printf '%s' '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' > "$trust"
    if ! awsl iam get-role --role-name "$role" >/dev/null 2>&1; then
        awsl iam create-role --role-name "$role" \
            --assume-role-policy-document "file://$(win "$trust")" >/dev/null
        echo "  IAM role $role: created"
    else
        echo "  IAM role $role: exists"
    fi
    awsl iam put-role-policy --role-name "$role" --policy-name "$name-policy" \
        --policy-document "file://$(win "$policy_file")" >/dev/null
}

wait_ready() {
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

# Sends the zip once, then polls until LastModified changes and CodeSize matches the zip.
upload_code() {
    local name="$1" zip="$2" size before info waited=0 f
    size=$(stat -c %s "$zip")
    before=$(awsl lambda get-function-configuration --function-name "$name" --query LastModified --output text)
    if AWS_MAX_ATTEMPTS=1 aws --endpoint-url="$FLOCI_ENDPOINT" --cli-connect-timeout 10 --cli-read-timeout 30 \
        lambda update-function-code --function-name "$name" --zip-file "fileb://$(win "$zip")" >/dev/null 2>&1; then
        echo "  code: uploaded"
    else
        echo "  code: sent, no reply yet - Floci is still processing it (polling up to ${UPLOAD_MAX_WAIT} s)"
    fi
    while (( waited < UPLOAD_MAX_WAIT )); do
        info=$(awsl lambda get-function-configuration --function-name "$name" \
            --query '[LastModified, CodeSize, LastUpdateStatus]' --output text 2>/dev/null || true)
        read -r -a f <<< "$info"
        if [[ "${f[0]:-}" != "$before" && "${f[1]:-}" == "$size" && "${f[2]:-}" != InProgress ]]; then
            (( waited > 0 )) && echo "  code: applied after ~${waited} s"
            return 0
        fi
        sleep 5; waited=$(( waited + 5 ))
    done
    echo "ERROR: $name code not applied after ${UPLOAD_MAX_WAIT} s - check: docker logs --tail 100 repair-shop-floci" >&2
    return 1
}

# Skips the config update when nothing changed, otherwise sends it once and polls.
CONFIG_QUERY='[Handler, Role, Runtime, Timeout, MemorySize, Environment.Variables.SECRETS_ID, Environment.Variables.AWS_ENDPOINT_URL, Environment.Variables.NODE_ENV]'
apply_config() {
    local name="$1" want current waited=0
    want=$(printf '%s\t' "$2" "$3" nodejs20.x 30 512 "$SECRET_NAME" "$LAMBDA_ENDPOINT" production)
    current() { awsl lambda get-function-configuration --function-name "$name" --query "$CONFIG_QUERY" --output text 2>/dev/null | tr -d '\r'; }
    if [[ "$(current)"$'\t' == "$want" ]]; then echo "  config: unchanged"; return 0; fi
    AWS_MAX_ATTEMPTS=1 aws --endpoint-url="$FLOCI_ENDPOINT" --cli-connect-timeout 10 --cli-read-timeout 30 \
        lambda update-function-configuration --function-name "$name" \
        --runtime nodejs20.x --handler "$2" --role "$3" \
        --timeout 30 --memory-size 512 --environment "$ENV_VARS" >/dev/null 2>&1 \
        || echo "  config: sent, no reply yet (polling up to ${UPLOAD_MAX_WAIT} s)"
    while (( waited < UPLOAD_MAX_WAIT )); do
        [[ "$(current)"$'\t' == "$want" ]] && { echo "  config: updated"; return 0; }
        sleep 5; waited=$(( waited + 5 ))
    done
    echo "ERROR: $name configuration not applied after ${UPLOAD_MAX_WAIT} s" >&2; return 1
}

# $1 = function name, $2 = folder under ROOT (e.g. services/orders-service), $3 = handler file
deploy() {
    local name="$1" src="$ROOT/$2" folder; folder="$(basename "$2")"
    local zip="$WORK/$name.zip"
    echo "$name"

    # The zip keeps the repo layout (<folder>/ + shared/) so require('../shared/...') still works.
    ( cd "$src" && npm ls --omit=dev >/dev/null 2>&1 ) \
        || echo "  WARNING: $2 node_modules incomplete - run npm install there" >&2
    "$ZIP_TOOL" -a -c -f "$(win "$zip")" \
        --exclude "$folder/test" --exclude "shared/test" --exclude "shared/scripts" --exclude "*.env" \
        -C "$(win "$(dirname "$src")")" "$folder" \
        -C "$(win "$ROOT/services")" shared
    echo "  package: $(( $(stat -c %s "$zip") / 1024 / 1024 )) MB"

    ensure_role "$name"
    local role_arn="arn:aws:iam::$ACCOUNT:role/$name-role"
    if awsl lambda get-function --function-name "$name" >/dev/null 2>&1; then
        upload_code "$name" "$zip"
        wait_ready "$name"
        apply_config "$name" "$folder/$3.handler" "$role_arn"
        echo "  Lambda $name: updated"
    else
        READ_TIMEOUT=300 awsl lambda create-function --function-name "$name" \
            --runtime nodejs20.x --handler "$folder/$3.handler" --role "$role_arn" \
            --timeout 30 --memory-size 512 --environment "$ENV_VARS" \
            --zip-file "fileb://$(win "$zip")" >/dev/null
        echo "  Lambda $name: created"
    fi
    wait_ready "$name"
}

# function name -> "folder handler-file"
declare -A TARGETS=(
    [repair-shop-orders]="services/orders-service lambda"
    [repair-shop-portal]="services/portal-service lambda"
    [repair-shop-technicians]="services/technicians-service lambda"
    [repair-shop-send-notification]="workers/send-notification index"
    [repair-shop-stats-calculator]="workers/stats-calculator index"
    [repair-shop-pickup-reminders]="workers/pickup-reminders index"
)
ORDER="repair-shop-orders repair-shop-portal repair-shop-technicians repair-shop-send-notification repair-shop-stats-calculator repair-shop-pickup-reminders"

# A worker is built when its index.js exists, is not empty and exports a handler.
worker_built() {
    local f="$ROOT/workers/$1/index.js"
    [[ -s "$f" ]] && grep -q "handler" "$f"
}

deploy_one() {
    local folder file
    read -r folder file <<< "${TARGETS[$1]}"
    if [[ "$folder" == workers/* ]] && ! worker_built "${folder#workers/}"; then
        echo "$1: SKIPPED (not built yet)"
        return 0
    fi
    deploy "$1" "$folder" "$file"
}

fn_exists() { awsl lambda get-function --function-name "$1" >/dev/null 2>&1; }

wire_sqs() {
    local fn="repair-shop-send-notification"
    local queue_arn="arn:aws:sqs:$REGION:$ACCOUNT:notification-queue" uuid
    uuid=$(awsl lambda list-event-source-mappings --function-name "$fn" --event-source-arn "$queue_arn" \
        --query 'EventSourceMappings[0].UUID' --output text)
    if [[ -z "$uuid" || "$uuid" == "None" ]]; then
        awsl lambda create-event-source-mapping --function-name "$fn" --event-source-arn "$queue_arn" \
            --batch-size 10 --function-response-types ReportBatchItemFailures >/dev/null
        echo "SQS trigger notification-queue -> $fn: created (batch 10, partial failures)"
    else
        awsl lambda update-event-source-mapping --uuid "$uuid" \
            --batch-size 10 --function-response-types ReportBatchItemFailures >/dev/null
        echo "SQS trigger notification-queue -> $fn: updated"
    fi
}

# Role that EventBridge Scheduler uses to invoke stats-calculator and pickup-reminders.
ensure_scheduler_role() {
    local role="repair-shop-scheduler-role" trust="$WORK/sched-trust.json" policy="$WORK/sched-policy.json"
    printf '%s' '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"scheduler.amazonaws.com"},"Action":"sts:AssumeRole"}]}' > "$trust"
    printf '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"lambda:InvokeFunction","Resource":["arn:aws:lambda:%s:%s:function:repair-shop-stats-calculator","arn:aws:lambda:%s:%s:function:repair-shop-pickup-reminders"]}]}' \
        "$REGION" "$ACCOUNT" "$REGION" "$ACCOUNT" > "$policy"
    awsl iam get-role --role-name "$role" >/dev/null 2>&1 \
        || awsl iam create-role --role-name "$role" --assume-role-policy-document "file://$(win "$trust")" >/dev/null
    awsl iam put-role-policy --role-name "$role" --policy-name "invoke-scheduled-workers" \
        --policy-document "file://$(win "$policy")" >/dev/null
}

# $1 = function, $2 = cron, $3 = label
wire_schedule() {
    local fn="$1" name="$1-daily"
    if ! fn_exists "$fn"; then echo "Schedule $name: SKIPPED (not deployed yet)"; return 0; fi
    ensure_scheduler_role
    local target="Arn=arn:aws:lambda:$REGION:$ACCOUNT:function:$fn,RoleArn=arn:aws:iam::$ACCOUNT:role/repair-shop-scheduler-role"
    local action=create-schedule word=created
    awsl scheduler get-schedule --name "$name" >/dev/null 2>&1 && { action=update-schedule; word=updated; }
    awsl scheduler "$action" --name "$name" --schedule-expression "$2" \
        --schedule-expression-timezone Africa/Cairo --flexible-time-window Mode=OFF \
        --target "$target" >/dev/null
    echo "Schedule $name ($3, Africa/Cairo): $word"
}

wire_all() {
    wire_sqs
    wire_schedule repair-shop-stats-calculator "cron(0 1 * * ? *)" "daily 01:00"
    wire_schedule repair-shop-pickup-reminders "cron(0 9 * * ? *)" "daily 09:00"
}

case "${1:-}" in
    --only)
        [[ -n "${2:-}" && -n "${TARGETS[${2:-}]:-}" ]] \
            || { echo "Usage: $0 --only <one of: $ORDER>" >&2; exit 1; }
        deploy_one "$2"
        ;;
    --wiring-only)
        wire_all
        ;;
    "")
        for FN in $ORDER; do deploy_one "$FN"; done
        wire_all
        ;;
    *)
        echo "Usage: $0 [--only <function> | --wiring-only]" >&2; exit 1
        ;;
esac

echo "Done. List: source infra/_lib.sh && awsl lambda list-functions --query 'Functions[].FunctionName'"
