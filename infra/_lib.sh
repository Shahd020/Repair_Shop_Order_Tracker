#!/usr/bin/env bash
# Shared helper for the infra scripts. SOURCE it, don't run it:
#     source infra/_lib.sh
#     awsl s3 ls
#
# No `set -euo pipefail` here: this file runs inside YOUR terminal when you source it,
# and `set -e` there would close the Git Bash window on the first failed command.
# The numbered scripts turn it on for themselves.

export AWS_PAGER=""

# Floci accepts any credentials; these dummy "test" values are not secrets.
export AWS_ACCESS_KEY_ID="test"
export AWS_SECRET_ACCESS_KEY="test"
export AWS_DEFAULT_REGION="us-east-1"
export AWS_REGION="us-east-1"

FLOCI_ENDPOINT="${FLOCI_ENDPOINT:-http://localhost:4566}"

awsl() {
    aws --endpoint-url="$FLOCI_ENDPOINT" "$@"
}

# The repo's .env (works whichever folder you run from).
FLOCI_ENV_FILE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/.env"

# env_value KEY → that key's value from .env, without surrounding quotes ("" if missing).
# Prints only to stdout so callers can capture it — never echo secrets to the terminal.
env_value() {
    [[ -f "$FLOCI_ENV_FILE" ]] || return 0
    node -e '
const lines = require("fs").readFileSync(process.argv[1], "utf8").split(/\r?\n/);
const line = lines.find((l) => l.trim().startsWith(process.argv[2] + "="));
if (line) {
    let v = line.slice(line.indexOf("=") + 1).trim();
    if ((v.startsWith("\"") && v.endsWith("\"")) || (v.startsWith("\x27") && v.endsWith("\x27"))) v = v.slice(1, -1);
    process.stdout.write(v);
}' "$FLOCI_ENV_FILE" "$1"
}

# Find the AWS CLI: already on PATH, or one of the two Windows install locations.
_floci_find_aws() {
    local dir
    local candidates=()

    command -v aws >/dev/null 2>&1 && return 0

    if [[ -n "${LOCALAPPDATA:-}" ]] && command -v cygpath >/dev/null 2>&1; then
        candidates+=("$(cygpath -u "$LOCALAPPDATA")/Programs/Amazon/AWSCLIV2")   # per-user install
    fi
    candidates+=("/c/Program Files/Amazon/AWSCLIV2")                             # all-users install

    for dir in "${candidates[@]}"; do
        if [[ -f "$dir/aws.exe" || -f "$dir/aws" ]]; then
            export PATH="$PATH:$dir"
            return 0
        fi
    done
    return 1
}

if ! _floci_find_aws; then
    echo "AWS CLI v2 is not installed — see the Lab 7 installation guide" >&2
    unset -f _floci_find_aws
    return 1
fi
unset -f _floci_find_aws

echo "Floci AWS helper loaded (endpoint: $FLOCI_ENDPOINT)."
