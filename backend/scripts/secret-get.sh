#!/usr/bin/env bash
# Default secret reader: prints one secret from the macOS login keychain. Usage: secret-get.sh <service> <account>
# Any other tool that prints the value for <service> <account> works too: point SECRET_GET in backend/.env at it.
set -euo pipefail
exec security find-generic-password -s "$1" -a "$2" -w 2>/dev/null
