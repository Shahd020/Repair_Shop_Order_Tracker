
#!/usr/bin/env bash

set -euo pipefail

source "$(dirname "$0")/_lib.sh"

ENV_FILE="$(dirname "$0")/../.env"
SECRET_NAME="repair-shop/config"
SECRET_FILE="$(mktemp)"

trap 'rm -f "$SECRET_FILE"' EXIT

echo "Preparing Secrets Manager configuration..."

# Check that .env exists
if [[ ! -f "$ENV_FILE" ]]; then
    echo "ERROR: .env file not found."
    exit 1
fi

# Get the SNS topic ARN
TOPIC_ARN=$(awsl sns list-topics \
    --query "Topics[?contains(TopicArn, ':order-events')].TopicArn | [0]" \
    --output text)

if [[ "$TOPIC_ARN" == "None" || -z "$TOPIC_ARN" ]]; then
    echo "ERROR: SNS topic order-events was not found."
    exit 1
fi

# Read .env and create a temporary JSON secret file
ENV_FILE="$ENV_FILE" SECRET_FILE="$SECRET_FILE" TOPIC_ARN="$TOPIC_ARN" node <<'NODE'
const fs = require('fs');

const envText = fs.readFileSync(process.env.ENV_FILE, 'utf8');
const values = {};

for (const line of envText.split(/\r?\n/)) {
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith('#')) continue;

    const separator = trimmed.indexOf('=');
    if (separator === -1) continue;

    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();

    if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
    ) {
        value = value.slice(1, -1);
    }

    values[key] = value;
}

const required = ['DATABASE_URL', 'JWT_SECRET', 'TURNSTILE_SECRET_KEY'];

for (const key of required) {
    if (!values[key]) {
        console.error(`ERROR: ${key} is missing from .env.`);
        process.exit(1);
    }
}

const secret = {
    DATABASE_URL: values.DATABASE_URL,
    JWT_SECRET: values.JWT_SECRET,
    TURNSTILE_SECRET_KEY: values.TURNSTILE_SECRET_KEY,
    SES_FROM_EMAIL: values.SES_FROM_EMAIL || '',
    SNS_TOPIC_ARN: process.env.TOPIC_ARN,
    PHOTOS_BUCKET: values.PHOTOS_BUCKET || 'device-photos',
    STATS_TABLE: values.STATS_TABLE || 'technician-stats',
    RATE_LIMIT_TABLE: values.RATE_LIMIT_TABLE || 'rate-limits',
    AWS_REGION: values.AWS_REGION || 'us-east-1'
};

fs.writeFileSync(process.env.SECRET_FILE, JSON.stringify(secret));
NODE

echo "Secret configuration prepared."

# Create or update the secret
if awsl secretsmanager describe-secret \
    --secret-id "$SECRET_NAME" >/dev/null 2>&1; then

    awsl secretsmanager update-secret \
        --secret-id "$SECRET_NAME" \
        --secret-string "$(cat "$SECRET_FILE")" >/dev/null

    echo "Existing secret updated."

else

    awsl secretsmanager create-secret \
        --name "$SECRET_NAME" \
        --secret-string "$(cat "$SECRET_FILE")" >/dev/null

    echo "New secret created."
fi

echo "Secrets Manager setup completed."
