
#!/usr/bin/env bash

set -euo pipefail

source "$(dirname "$0")/_lib.sh"

echo "Creating DynamoDB tables..."

# Table 1: Technician statistics
if awsl dynamodb describe-table --table-name technician-stats >/dev/null 2>&1; then
    echo "technician-stats already exists. Skipping."
else
    awsl dynamodb create-table \
        --table-name technician-stats \
        --attribute-definitions AttributeName=technician_id,AttributeType=S \
        --key-schema AttributeName=technician_id,KeyType=HASH \
        --billing-mode PAY_PER_REQUEST
    echo "technician-stats created."
fi

# Table 2: Tracking rate limits
if awsl dynamodb describe-table --table-name rate-limits >/dev/null 2>&1; then
    echo "rate-limits already exists. Skipping."
else
    awsl dynamodb create-table \
        --table-name rate-limits \
        --attribute-definitions AttributeName=key,AttributeType=S \
        --key-schema AttributeName=key,KeyType=HASH \
        --billing-mode PAY_PER_REQUEST
    echo "rate-limits created."
fi
# Enable TTL on rate-limits
awsl dynamodb wait table-exists --table-name rate-limits

awsl dynamodb update-time-to-live \
    --table-name rate-limits \
    --time-to-live-specification "Enabled=true,AttributeName=expires_at"

echo "DynamoDB setup completed."
