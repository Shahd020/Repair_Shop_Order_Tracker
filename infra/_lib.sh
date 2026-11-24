
#!/usr/bin/env bash

set -euo pipefail
export AWS_PAGER=""

export PATH="$PATH:$(cygpath -u "$LOCALAPPDATA")/Programs/Amazon/AWSCLIV2"

export AWS_ACCESS_KEY_ID="test"
export AWS_SECRET_ACCESS_KEY="test"
export AWS_DEFAULT_REGION="us-east-1"
export AWS_REGION="us-east-1"

FLOCI_ENDPOINT="http://localhost:4566"

awsl() {
    aws --endpoint-url="$FLOCI_ENDPOINT" "$@"
}

echo "Floci AWS helper loaded successfully."
