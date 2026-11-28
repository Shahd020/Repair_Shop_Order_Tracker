#!/usr/bin/env bash
# Creates every local AWS resource on Floci, in dependency order. Safe to run again.
#   docker compose up -d  ->  bash infra/setup-all.sh  ->  bash infra/check.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! curl -s -o /dev/null -m 3 http://localhost:4566/_floci/health; then
    echo "ERROR: Floci is not reachable on http://localhost:4566 - run: docker compose up -d" >&2
    exit 1
fi

echo "Starting infrastructure setup..."

# 04 needs the topic and queue from 03.
# 06 (Lambdas, ~5-10 min the first time) needs the secret from 04; 07 (API Gateway) needs the Lambdas.
for script in 01-s3.sh 02-dynamodb.sh 03-sns-sqs.sh 04-secrets.sh 05-ses.sh 06-lambdas.sh 07-api-gateway.sh; do
    echo ""
    echo "== $script =="
    bash "$SCRIPT_DIR/$script"
done

echo ""
echo "All infrastructure resources are configured. Run: bash infra/check.sh"
