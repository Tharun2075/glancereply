#!/usr/bin/env bash
# Stores one secret in the macOS login keychain; the value is typed at a hidden prompt, never echoed.
# Usage: secret-put.sh <service> <account>
set -euo pipefail
[ $# -eq 2 ] || { echo "usage: secret-put.sh <service> <account>" >&2; exit 2; }
exec security add-generic-password -U -s "$1" -a "$2" -w
