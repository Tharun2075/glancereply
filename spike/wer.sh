#!/usr/bin/env bash
# WER over the 10 fixture phrases against ws://127.0.0.1:18787/stt (override: STT_URL, MAX_WER).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
exec python3 "$here/wer.py"
