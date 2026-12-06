#!/bin/bash
# npm run demo: the app with built-in sample chats in the Even Hub simulator.
# No backend, no Telegram, no Claude, no keys. Nothing is sent anywhere.
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${DEMO_PORT:-5174}"
VITE_GLR_DEMO=1 npx vite --port "$PORT" --strictPort >/dev/null 2>&1 &
VITE_PID=$!
trap 'kill $VITE_PID 2>/dev/null || true' EXIT
for _ in $(seq 1 40); do curl -fs "http://127.0.0.1:$PORT/" >/dev/null 2>&1 && break; sleep 0.25; done
echo "Demo app on http://127.0.0.1:$PORT (sample chats; taps never send)"
if [ "${DEMO_NO_SIM:-}" = "1" ]; then wait "$VITE_PID"; exit 0; fi
npx -y @evenrealities/evenhub-simulator@0.9.5 "http://127.0.0.1:$PORT" "$@"
