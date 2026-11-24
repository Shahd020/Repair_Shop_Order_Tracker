#!/usr/bin/env bash
# Creates the DynamoDB tables:
#   technician-stats  PK technician_id (Number — our database ids are integers)  (Service 3)
#   rate-limits       PK key (String, e.g. "1.2.3.4#/api/tracking"), TTL on expires_at  (Service 2)

set -euo pipefail

source "$(dirname "$0")/_lib.sh" || exit 1

create_stats_table() {
    awsl dynamodb create-table \
        --table-name technician-stats \
        --attribute-definitions AttributeName=technician_id,AttributeType=N \
        --key-schema AttributeName=technician_id,KeyType=HASH \
        --billing-mode PAY_PER_REQUEST >/dev/null
    awsl dynamodb wait table-exists --table-name technician-stats
}

# ---------- technician-stats ----------
if awsl dynamodb describe-table --table-name technician-stats >/dev/null 2>&1; then
    KEY_TYPE=$(awsl dynamodb describe-table --table-name technician-stats \
        --query "Table.AttributeDefinitions[?AttributeName=='technician_id'].AttributeType | [0]" \
        --output text)

    if [[ "$KEY_TYPE" == "N" ]]; then
        echo "DynamoDB technician-stats: already exists (key technician_id: N)"
    else
        # Old version of this script made the key a String. Fix it only if no data would be lost.
        ITEMS=$(awsl dynamodb scan --table-name technician-stats --select COUNT --query Count --output text)
        if [[ "$ITEMS" == "0" ]]; then
            echo "DynamoDB technician-stats: key type was $KEY_TYPE and the table is empty — recreating with N"
            awsl dynamodb delete-table --table-name technician-stats >/dev/null
            awsl dynamodb wait table-not-exists --table-name technician-stats
            create_stats_table
            echo "DynamoDB technician-stats: recreated (key technician_id: N)"
        else
            echo "ERROR: technician-stats has key type $KEY_TYPE but must be N, and it holds $ITEMS item(s)." >&2
            echo "Fix: the stats are recalculated nightly, so it is safe to delete the table and re-run:" >&2
            echo "     source infra/_lib.sh && awsl dynamodb delete-table --table-name technician-stats" >&2
            echo "     bash infra/02-dynamodb.sh" >&2
            exit 1
        fi
    fi
else
    create_stats_table
    echo "DynamoDB technician-stats: created (key technician_id: N)"
fi

# ---------- rate-limits ----------
if awsl dynamodb describe-table --table-name rate-limits >/dev/null 2>&1; then
    echo "DynamoDB rate-limits: already exists"
else
    awsl dynamodb create-table \
        --table-name rate-limits \
        --attribute-definitions AttributeName=key,AttributeType=S \
        --key-schema AttributeName=key,KeyType=HASH \
        --billing-mode PAY_PER_REQUEST >/dev/null
    awsl dynamodb wait table-exists --table-name rate-limits
    echo "DynamoDB rate-limits: created"
fi

# TTL: only turn it on if it isn't already (real AWS returns an error on a second call).
TTL=$(awsl dynamodb describe-time-to-live --table-name rate-limits \
    --query 'TimeToLiveDescription.[TimeToLiveStatus,AttributeName]' --output text)

if [[ "$TTL" == $'ENABLED\texpires_at' ]]; then
    echo "DynamoDB rate-limits TTL on expires_at: already enabled"
else
    awsl dynamodb update-time-to-live \
        --table-name rate-limits \
        --time-to-live-specification "Enabled=true,AttributeName=expires_at" >/dev/null
    echo "DynamoDB rate-limits TTL on expires_at: enabled"
fi
