
#!/usr/bin/env bash

set -euo pipefail

source "$(dirname "$0")/_lib.sh"

ENV_FILE="$(dirname "$0")/../.env"

echo "Configuring SES sender identity..."

# Check that .env exists
if [[ ! -f "$ENV_FILE" ]]; then
    echo "ERROR: .env file not found."
    exit 1
fi

# Read sender email without printing it
SES_FROM_EMAIL=$(node -e '
const fs = require("fs");
const lines = fs.readFileSync(process.argv[1], "utf8").split(/\r?\n/);
const line = lines.find(x => x.trim().startsWith("SES_FROM_EMAIL="));
if (line) console.log(line.substring(line.indexOf("=") + 1).trim());
' "$ENV_FILE")

if [[ -z "$SES_FROM_EMAIL" ]]; then
    echo "ERROR: SES_FROM_EMAIL is missing from .env."
    exit 1
fi

# Create SES email identity
if awsl ses get-identity-verification-attributes \
    --identities "$SES_FROM_EMAIL" >/dev/null 2>&1; then
    echo "SES identity check completed."
fi

awsl ses verify-email-identity \
    --email-address "$SES_FROM_EMAIL"

echo "SES sender identity configured."
