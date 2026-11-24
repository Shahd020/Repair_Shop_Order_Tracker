#!/usr/bin/env bash
# Creates/updates the secret repair-shop/config in Secrets Manager from the repo's .env.
# Lambdas read it once at start-up (Lab 8 pattern). Values are NEVER printed.
# Keys: DATABASE_URL, JWT_SECRET, TURNSTILE_SECRET_KEY, SES_FROM_EMAIL, SNS_TOPIC_ARN,
#       NOTIFICATION_QUEUE_URL, ALLOWED_ORIGINS, PHOTOS_BUCKET, STATS_TABLE,
#       RATE_LIMIT_TABLE, AWS_REGION

set -euo pipefail

source "$(dirname "$0")/_lib.sh" || exit 1

SECRET_NAME="repair-shop/config"

if [[ ! -f "$FLOCI_ENV_FILE" ]]; then
    echo "ERROR: .env not found. Copy .env.example to .env and fill it in." >&2
    exit 1
fi

# Required values: say exactly which one is missing.
MISSING=()
for KEY in DATABASE_URL JWT_SECRET TURNSTILE_SECRET_KEY SES_FROM_EMAIL; do
    [[ -n "$(env_value "$KEY")" ]] || MISSING+=("$KEY")
done
if (( ${#MISSING[@]} > 0 )); then
    echo "ERROR: fill these in .env, then run this script again: ${MISSING[*]}" >&2
    echo "  (local test values: TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA," >&2
    echo "   SES_FROM_EMAIL=notifications@repairshop.local)" >&2
    exit 1
fi

# Resources created by 03-sns-sqs.sh must exist first.
TOPIC_ARN=$(awsl sns list-topics \
    --query "Topics[?ends_with(TopicArn, ':order-events')].TopicArn | [0]" --output text)
if [[ "$TOPIC_ARN" == "None" || -z "$TOPIC_ARN" ]]; then
    echo "ERROR: SNS topic order-events not found — run infra/03-sns-sqs.sh first." >&2
    exit 1
fi
QUEUE_URL="$(env_value NOTIFICATION_QUEUE_URL)"
if [[ -z "$QUEUE_URL" ]]; then
    QUEUE_URL=$(awsl sqs get-queue-url --queue-name notification-queue --query QueueUrl --output text)
fi

# Write the JSON to a private temp file (values go through environment variables to node,
# never onto the screen or the command line), then hand the FILE to the AWS CLI.
SECRET_FILE="$(mktemp)"
trap 'rm -f "$SECRET_FILE"' EXIT   # backup: removed even if a later step fails
chmod 600 "$SECRET_FILE"

S_DATABASE_URL="$(env_value DATABASE_URL)" \
S_JWT_SECRET="$(env_value JWT_SECRET)" \
S_TURNSTILE_SECRET_KEY="$(env_value TURNSTILE_SECRET_KEY)" \
S_SES_FROM_EMAIL="$(env_value SES_FROM_EMAIL)" \
S_SNS_TOPIC_ARN="$TOPIC_ARN" \
S_NOTIFICATION_QUEUE_URL="$QUEUE_URL" \
S_ALLOWED_ORIGINS="$(env_value ALLOWED_ORIGINS)" \
S_PHOTOS_BUCKET="$(env_value PHOTOS_BUCKET)" \
S_STATS_TABLE="$(env_value STATS_TABLE)" \
S_RATE_LIMIT_TABLE="$(env_value RATE_LIMIT_TABLE)" \
S_AWS_REGION="$(env_value AWS_REGION)" \
node -e '
const e = process.env;
const secret = {
    DATABASE_URL: e.S_DATABASE_URL,
    JWT_SECRET: e.S_JWT_SECRET,
    TURNSTILE_SECRET_KEY: e.S_TURNSTILE_SECRET_KEY,
    SES_FROM_EMAIL: e.S_SES_FROM_EMAIL,
    SNS_TOPIC_ARN: e.S_SNS_TOPIC_ARN,
    NOTIFICATION_QUEUE_URL: e.S_NOTIFICATION_QUEUE_URL,
    ALLOWED_ORIGINS: e.S_ALLOWED_ORIGINS || "http://localhost:5500",
    PHOTOS_BUCKET: e.S_PHOTOS_BUCKET || "device-photos",
    STATS_TABLE: e.S_STATS_TABLE || "technician-stats",
    RATE_LIMIT_TABLE: e.S_RATE_LIMIT_TABLE || "rate-limits",
    AWS_REGION: e.S_AWS_REGION || "us-east-1",
};
require("fs").writeFileSync(process.argv[1], JSON.stringify(secret));
' "$SECRET_FILE"

# Native aws.exe on Windows needs a Windows path (C:\...), not Git Bash's /tmp/...
SECRET_PATH="$SECRET_FILE"
command -v cygpath >/dev/null 2>&1 && SECRET_PATH="$(cygpath -w "$SECRET_FILE")"

if awsl secretsmanager describe-secret --secret-id "$SECRET_NAME" >/dev/null 2>&1; then
    awsl secretsmanager put-secret-value --secret-id "$SECRET_NAME" \
        --secret-string "file://$SECRET_PATH" >/dev/null
    echo "Secret $SECRET_NAME: updated (11 keys)"
else
    awsl secretsmanager create-secret --name "$SECRET_NAME" \
        --secret-string "file://$SECRET_PATH" >/dev/null
    echo "Secret $SECRET_NAME: created (11 keys)"
fi

rm -f "$SECRET_FILE"
