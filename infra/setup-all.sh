
#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Starting complete infrastructure setup..."

for script in \
    01-s3.sh \
    02-dynamodb.sh \
    03-sns-sqs.sh \
    04-secrets.sh \
    05-ses.sh
do
    echo ""
    echo "=================================="
    echo "Running $script"
    echo "=================================="

    bash "$SCRIPT_DIR/$script"
done

echo ""
echo "All infrastructure resources are configured successfully!"
