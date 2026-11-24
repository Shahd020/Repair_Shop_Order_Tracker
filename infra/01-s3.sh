#!/usr/bin/env bash
# Creates the S3 bucket for device photos (Service 1).

set -euo pipefail

source "$(dirname "$0")/_lib.sh" || exit 1

BUCKET_NAME="device-photos"

if awsl s3api head-bucket --bucket "$BUCKET_NAME" >/dev/null 2>&1; then
    echo "S3 bucket $BUCKET_NAME: already exists"
else
    awsl s3 mb "s3://$BUCKET_NAME" >/dev/null
    echo "S3 bucket $BUCKET_NAME: created"
fi
