#!/usr/bin/env bash

set -euo pipefail

source "$(dirname "$0")/_lib.sh"

BUCKET_NAME="device-photos"

echo "Creating S3 bucket: $BUCKET_NAME"

if awsl s3api head-bucket --bucket "$BUCKET_NAME" 2>/dev/null; then
    echo "Bucket already exists. Skipping."
else
    awsl s3 mb "s3://$BUCKET_NAME"
    echo "Bucket created successfully."
fi