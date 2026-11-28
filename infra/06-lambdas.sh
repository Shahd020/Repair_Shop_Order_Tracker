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
# Workers that are deployed also get wired: SQS notification-queue → send-notification
# (batch 10, ReportBatchItemFailures); EventBridge Scheduler (Africa/Cairo) stats-calculator 01:00
# and pickup-reminders 09:00.
# Options:  (none) everything  |  --only <function> one Lambda  |  --wiring-only  trigger + schedules
# Needs Git Bash on Windows (uses Windows' built-in tar.exe to make .zip files).

set -euo pipefail

source "$(dirname "$0")/_lib.sh" || exit 1

# No call may hang forever. Floci takes ~3 min to process a ~9 MB update-function-code and
# sometimes never sends the reply; the CLI then times out and RETRIES (re-uploading each time),
# which looked like an endless hang. So: every call gets connect/read timeouts, and the code
# upload is sent once (no retries) and then confirmed by polling (see upload_code).
READ_TIMEOUT=60
export AWS_MAX_ATTEMPTS=2                   # CLI default retries 4× on a timeout → minutes of "hang"
UPLOAD_MAX_WAIT="${UPLOAD_MAX_WAIT:-600}"   # seconds to wait for Floci to apply a code upload
awsl() { aws --endpoint-url="$FLOCI_ENDPOINT" --cli-connect-timeout 10 --cli-read-timeout "$READ_TIMEOUT" "$@"; }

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
const ses = { Effect: "Allow", Action: ["ses:SendEmail", "ses:SendRawEmail"], Resource: "*" };
if (name === "repair-shop-send-notification") s.push(ses,
  { Effect: "Allow", Action: ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"], Resource: arn("sqs", "notification-queue") });
if (name === "repair-shop-pickup-reminders") s.push(ses);
if (name === "repair-shop-stats-calculator") s.push(
  { Effect: "Allow", Action: ["dynamodb:PutItem", "dynamodb:UpdateItem"], Resource: arn("dynamodb", "table/technician-stats") });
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

# $1 = function name, $2 = zip. Sends the code ONCE, then polls until Floci shows the new code
# (LastModified changed + CodeSize = zip size; Floci's CodeSha256 isn't the zip's hash, so it
# can't be compared). A missing reply is OK as long as the code arrives within UPLOAD_MAX_WAIT.
upload_code() {
    local name="$1" zip="$2" size before info waited=0 f
    size=$(stat -c %s "$zip")
    before=$(awsl lambda get-function-configuration --function-name "$name" --query LastModified --output text)
    if AWS_MAX_ATTEMPTS=1 aws --endpoint-url="$FLOCI_ENDPOINT" --cli-connect-timeout 10 --cli-read-timeout 30 \
        lambda update-function-code --function-name "$name" --zip-file "fileb://$(win "$zip")" >/dev/null 2>&1; then
        echo "  code: uploaded"
    else
        echo "  code: sent, no reply yet — Floci is still processing it (polling up to ${UPLOAD_MAX_WAIT} s)"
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
    echo "ERROR: $name code not applied after ${UPLOAD_MAX_WAIT} s — check: docker logs --tail 100 repair-shop-floci" >&2
    return 1
}

# $1 = function name, $2 = handler, $3 = role ARN. Floci can also leave update-function-configuration
# without a reply, so: skip it when nothing changed; otherwise send once and poll until it shows.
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
    local stage="$WORK/$name" zip="$WORK/$name.zip"
    echo "$name"

    # 1+2. Zip straight from the repo (no copying — copying node_modules took minutes on Windows):
    #      the code + its node_modules + shared/ ; tests, scripts and .env files are left out.
    ( cd "$src" && npm ls --omit=dev >/dev/null 2>&1 ) \
        || echo "  WARNING: $2 node_modules incomplete — run npm install there" >&2
    "$ZIP_TOOL" -a -c -f "$(win "$zip")" \
        --exclude "$folder/test" --exclude "shared/test" --exclude "shared/scripts" --exclude "*.env" \
        -C "$(win "$(dirname "$src")")" "$folder" \
        -C "$(win "$ROOT/services")" shared
    echo "  package: $(( $(stat -c %s "$zip") / 1024 / 1024 )) MB"

    # 3. Role, then create or update the function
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

# ---------- what can be deployed: name → "folder handler-file" ----------
declare -A TARGETS=(
    [repair-shop-orders]="services/orders-service lambda"
    [repair-shop-portal]="services/portal-service lambda"
    [repair-shop-technicians]="services/technicians-service lambda"
    [repair-shop-send-notification]="workers/send-notification index"
    [repair-shop-stats-calculator]="workers/stats-calculator index"
    [repair-shop-pickup-reminders]="workers/pickup-reminders index"
)
ORDER="repair-shop-orders repair-shop-portal repair-shop-technicians repair-shop-send-notification repair-shop-stats-calculator repair-shop-pickup-reminders"

worker_built() {   # $1 = worker folder name: index.js exists, not empty, exports a handler
    local f="$ROOT/workers/$1/index.js"
    [[ -s "$f" ]] && grep -q "handler" "$f"
}

deploy_one() {   # $1 = function name
    local folder file
    read -r folder file <<< "${TARGETS[$1]}"
    if [[ "$folder" == workers/* ]] && ! worker_built "${folder#workers/}"; then
        echo "$1: SKIPPED (not built yet)"
        return 0
    fi
    deploy "$1" "$folder" "$file"
}

fn_exists() { awsl lambda get-function --function-name "$1" >/dev/null 2>&1; }

# ---------- wiring: SQS trigger + daily schedules (only for deployed workers) ----------
wire_sqs() {
    local fn="repair-shop-send-notification"
    local queue_arn="arn:aws:sqs:$REGION:$ACCOUNT:notification-queue" uuid
    if ! fn_exists "$fn"; then echo "SQS trigger → $fn: SKIPPED (not built yet)"; return 0; fi
    uuid=$(awsl lambda list-event-source-mappings --function-name "$fn" --event-source-arn "$queue_arn" \
        --query 'EventSourceMappings[0].UUID' --output text)
    if [[ -z "$uuid" || "$uuid" == "None" ]]; then
        awsl lambda create-event-source-mapping --function-name "$fn" --event-source-arn "$queue_arn" \
            --batch-size 10 --function-response-types ReportBatchItemFailures >/dev/null
        echo "SQS trigger notification-queue → $fn: created (batch 10, partial failures)"
    else
        awsl lambda update-event-source-mapping --uuid "$uuid" \
            --batch-size 10 --function-response-types ReportBatchItemFailures >/dev/null
        echo "SQS trigger notification-queue → $fn: updated"
    fi
}

ensure_scheduler_role() {   # one role EventBridge Scheduler uses to invoke the scheduled workers
    local role="repair-shop-scheduler-role" trust="$WORK/sched-trust.json" policy="$WORK/sched-policy.json"
    printf '%s' '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"scheduler.amazonaws.com"},"Action":"sts:AssumeRole"}]}' > "$trust"
    printf '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"lambda:InvokeFunction","Resource":["arn:aws:lambda:%s:%s:function:repair-shop-stats-calculator","arn:aws:lambda:%s:%s:function:repair-shop-pickup-reminders"]}]}' \
        "$REGION" "$ACCOUNT" "$REGION" "$ACCOUNT" > "$policy"
    awsl iam get-role --role-name "$role" >/dev/null 2>&1 \
        || awsl iam create-role --role-name "$role" --assume-role-policy-document "file://$(win "$trust")" >/dev/null
    awsl iam put-role-policy --role-name "$role" --policy-name "invoke-scheduled-workers" \
        --policy-document "file://$(win "$policy")" >/dev/null
}

wire_schedule() {   # $1 = function, $2 = cron, $3 = label
    local fn="$1" name="$1-daily"
    if ! fn_exists "$fn"; then echo "Schedule $name: SKIPPED (not built yet)"; return 0; fi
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
    wire_schedule repair-shop-stats-calculator  "cron(0 1 * * ? *)" "daily 01:00"
    wire_schedule repair-shop-pickup-reminders  "cron(0 9 * * ? *)" "daily 09:00"
}

# ---------- options ----------
#   (none)                 deploy every Lambda (workers only if built), then wiring
#   --only <function>      redeploy ONE Lambda (code + config) — fast, e.g. --only repair-shop-orders
#   --wiring-only          only the SQS trigger + schedules (no packaging)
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
