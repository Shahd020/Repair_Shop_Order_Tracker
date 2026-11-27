#!/usr/bin/env bash
# Prints PASS/FAIL for every resource and setting the services depend on.
# Exit code 0 = all PASS. Never prints secret values.

set -uo pipefail   # no -e: a failing check must not stop the remaining checks

source "$(dirname "$0")/_lib.sh" || exit 1

PASS=0
FAIL=0
ACCOUNT="000000000000"   # Floci's fixed account id
TOPIC_ARN="arn:aws:sns:us-east-1:$ACCOUNT:order-events"
QUEUE_ARN="arn:aws:sqs:us-east-1:$ACCOUNT:notification-queue"
DLQ_ARN="arn:aws:sqs:us-east-1:$ACCOUNT:notification-dlq"
QUEUE_URL="$FLOCI_ENDPOINT/$ACCOUNT/notification-queue"
SECRET_KEYS="DATABASE_URL JWT_SECRET TURNSTILE_SECRET_KEY SES_FROM_EMAIL SNS_TOPIC_ARN NOTIFICATION_QUEUE_URL ALLOWED_ORIGINS PHOTOS_BUCKET STATS_TABLE RATE_LIMIT_TABLE AWS_REGION"

check() {
    local name="$1"
    shift
    if "$@" >/dev/null 2>&1; then
        echo "[PASS] $name"
        ((PASS+=1))
    else
        echo "[FAIL] $name"
        ((FAIL+=1))
    fi
}

# json_test '<JS expression using j>' — reads JSON on stdin, exit 0 if the expression is true.
json_test() {
    node -e '
let s = "";
process.stdin.on("data", (d) => (s += d)).on("end", () => {
    try { const j = JSON.parse(s); process.exit(eval(process.argv[1]) ? 0 : 1); }
    catch { process.exit(1); }
});' "$1"
}

# ---------- individual checks ----------
check_stats_key_n() {
    [[ "$(awsl dynamodb describe-table --table-name technician-stats \
        --query "Table.AttributeDefinitions[?AttributeName=='technician_id'].AttributeType | [0]" \
        --output text)" == "N" ]]
}

check_ttl() {
    [[ "$(awsl dynamodb describe-time-to-live --table-name rate-limits \
        --query 'TimeToLiveDescription.[TimeToLiveStatus,AttributeName]' --output text)" == $'ENABLED\texpires_at' ]]
}

check_topic() {
    [[ "$(awsl sns list-topics --query "Topics[?TopicArn=='$TOPIC_ARN'] | length(@)" --output text)" == "1" ]]
}

check_redrive() {
    awsl sqs get-queue-attributes --queue-url "$QUEUE_URL" --attribute-names RedrivePolicy \
        --query 'Attributes.RedrivePolicy' --output text \
    | json_test "j.deadLetterTargetArn === '$DLQ_ARN' && Number(j.maxReceiveCount) === 3"
}

check_subscription() {
    [[ "$(awsl sns list-subscriptions-by-topic --topic-arn "$TOPIC_ARN" \
        --query "Subscriptions[?Protocol=='sqs' && Endpoint=='$QUEUE_ARN'] | length(@)" --output text)" == "1" ]]
}

check_queue_policy() {
    awsl sqs get-queue-attributes --queue-url "$QUEUE_URL" --attribute-names Policy \
        --query 'Attributes.Policy' --output text \
    | json_test "j.Statement.some((s) => s.Effect === 'Allow'
        && JSON.stringify(s.Principal).includes('sns.amazonaws.com')
        && [].concat(s.Action).includes('sqs:SendMessage')
        && JSON.stringify(s.Condition || {}).includes('$TOPIC_ARN'))"
}

check_secret_keys() {
    # The secret JSON goes straight into node, which only checks KEY NAMES. Nothing is printed.
    awsl secretsmanager get-secret-value --secret-id repair-shop/config \
        --query SecretString --output text \
    | json_test "'$SECRET_KEYS'.split(' ').every((k) => typeof j[k] === 'string' && j[k] !== '')"
}

check_ses() {
    local email
    email="$(env_value SES_FROM_EMAIL)"
    [[ -n "$email" ]] || return 1
    [[ "$(awsl ses get-identity-verification-attributes --identities "$email" \
        --query "VerificationAttributes.\"$email\".VerificationStatus" --output text)" == "Success" ]]
}

check_lambda_active() {
    [[ "$(awsl lambda get-function-configuration --function-name "$1" \
        --query '[State, LastUpdateStatus]' --output text)" == $'Active\tSuccessful' ]]
}

check_api() {
    [[ "$(awsl apigatewayv2 get-apis --query "Items[?Name=='repair-shop-api'] | length(@)" --output text)" == "1" ]]
}

check_api_401() {   # GET /api/orders through API Gateway without a token → 401 in our error format
    local url
    url="$(cat "$(dirname "$0")/.api-url" 2>/dev/null)" || return 1
    [[ -n "$url" ]] || return 1
    curl -s -m 60 "$url/api/orders" | json_test "j.error && j.error.code === 'UNAUTHORIZED'"
}

echo "Checking Floci infrastructure..."
echo ""

check "S3 bucket: device-photos"                         awsl s3api head-bucket --bucket device-photos
check "DynamoDB table: technician-stats"                 awsl dynamodb describe-table --table-name technician-stats
check "DynamoDB technician-stats key technician_id is N" check_stats_key_n
check "DynamoDB table: rate-limits"                      awsl dynamodb describe-table --table-name rate-limits
check "DynamoDB rate-limits TTL enabled on expires_at"   check_ttl
check "SNS topic: order-events"                          check_topic
check "SQS queue: notification-queue"                    awsl sqs get-queue-url --queue-name notification-queue
check "SQS queue: notification-dlq"                      awsl sqs get-queue-url --queue-name notification-dlq
check "SQS redrive → notification-dlq, maxReceiveCount 3" check_redrive
check "SNS → SQS subscription"                           check_subscription
check "SQS queue policy allows SNS order-events"         check_queue_policy
check "Secret repair-shop/config has all 11 keys"        check_secret_keys
check "SES sender (SES_FROM_EMAIL) verified: Success"    check_ses
check "Lambda repair-shop-orders Active"                 check_lambda_active repair-shop-orders
check "Lambda repair-shop-portal Active"                 check_lambda_active repair-shop-portal
check "Lambda repair-shop-technicians Active"            check_lambda_active repair-shop-technicians
check "API Gateway HTTP API: repair-shop-api"            check_api
check "API URL (infra/.api-url): GET /api/orders → 401"  check_api_401

echo ""
echo "=================================="
echo "Passed: $PASS"
echo "Failed: $FAIL"
echo "=================================="

[[ "$FAIL" -eq 0 ]]
