#!/usr/bin/env bash
# Verifies the sender address (SES_FROM_EMAIL from .env) in SES so emails can be sent from it.

set -euo pipefail

source "$(dirname "$0")/_lib.sh" || exit 1

SES_FROM_EMAIL="$(env_value SES_FROM_EMAIL)"   # quotes around the value are removed by env_value

if [[ -z "$SES_FROM_EMAIL" ]]; then
    echo "ERROR: fill SES_FROM_EMAIL in .env (local test value: notifications@repairshop.local)." >&2
    exit 1
fi

# Safe to repeat: verifying an address that is already verified changes nothing.
awsl ses verify-email-identity --email-address "$SES_FROM_EMAIL" >/dev/null

STATUS=$(awsl ses get-identity-verification-attributes --identities "$SES_FROM_EMAIL" \
    --query "VerificationAttributes.\"$SES_FROM_EMAIL\".VerificationStatus" --output text)
echo "SES sender identity: $STATUS"
