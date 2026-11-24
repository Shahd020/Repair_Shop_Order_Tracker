
#!/usr/bin/env bash

set -uo pipefail

source "$(dirname "$0")/_lib.sh"

PASS=0
FAIL=0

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

echo "Checking Floci infrastructure..."
echo ""

# S3
check "S3 bucket: device-photos" \
    awsl s3api head-bucket --bucket device-photos

# DynamoDB tables
check "DynamoDB table: technician-stats" \
    awsl dynamodb describe-table --table-name technician-stats

check "DynamoDB table: rate-limits" \
    awsl dynamodb describe-table --table-name rate-limits

# Verify TTL is enabled on expires_at
check_ttl() {
    local result

    result=$(awsl dynamodb describe-time-to-live \
        --table-name rate-limits \
        --query 'TimeToLiveDescription.[TimeToLiveStatus,AttributeName]' \
        --output text) || return 1

    [[ "$result" == $'ENABLED\texpires_at' ]]
}

check "DynamoDB TTL: expires_at enabled" check_ttl

# Verify SNS topic exists
check_sns() {
    local result

    result=$(awsl sns list-topics \
        --query "Topics[?TopicArn=='arn:aws:sns:us-east-1:000000000000:order-events'] | length(@)" \
        --output text) || return 1

    [[ "$result" == "1" ]]
}

check "SNS topic: order-events" check_sns

# SQS queues
check "SQS queue: notification-queue" \
    awsl sqs get-queue-url --queue-name notification-queue

check "SQS queue: notification-dlq" \
    awsl sqs get-queue-url --queue-name notification-dlq

# Secrets Manager
check "Secrets Manager: repair-shop/config" \
    awsl secretsmanager describe-secret --secret-id repair-shop/config

# SES identity
check "SES sender identity" \
    awsl ses get-identity-verification-attributes \
    --identities notifications@repairshop.local

echo ""
echo "=================================="
echo "Infrastructure check completed."
echo "Passed: $PASS"
echo "Failed: $FAIL"
echo "=================================="

if [[ "$FAIL" -gt 0 ]]; then
    exit 1
fi
