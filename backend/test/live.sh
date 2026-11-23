#!/usr/bin/env bash
# Live Saved Messages + Claude test. The backend must NOT be running (one process per Telegram session).
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="$(node -e 'console.log(require("./config.json").port ?? 18787)')"
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "FAIL backend is running on port $PORT; stop it first" >&2
  exit 2
fi
exec npx tsx test/live.ts
