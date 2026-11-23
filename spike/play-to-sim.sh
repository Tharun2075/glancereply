#!/usr/bin/env bash
# Usage: play-to-sim.sh file.wav   (env AUTOMATION_PORT = simulator automation port, optional)
# Plays the WAV into BlackHole 2ch (simulator mic) while long_press is held, then releases.
set -euo pipefail
wav="${1:?usage: play-to-sim.sh file.wav}"
port="${AUTOMATION_PORT:-}"
dev_name="${BLACKHOLE_NAME:-BlackHole 2ch}"

# audiotoolbox output index of the device, found at runtime
idx="$(ffmpeg -hide_banner -f lavfi -i anullsrc -t 0.1 -f audiotoolbox -list_devices true - 2>&1 |
  sed -n "s/.*\[\([0-9]*\)\] *${dev_name}, .*/\1/p" | head -1)"
if [ -z "$idx" ]; then echo "play-to-sim: no audio output named '$dev_name'" >&2; exit 3; fi

input() {
  [ -n "$port" ] || return 0
  printf '{"action":"%s"}' "$1" > "$tmp"
  curl -fsS -X POST -H 'Content-Type: application/json' --data-binary "@$tmp" "http://127.0.0.1:$port/api/input" > /dev/null
}
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

input long_press
sleep 0.5
ffmpeg -hide_banner -loglevel error -re -i "$wav" -ar 48000 -ac 2 -f audiotoolbox -audio_device_index "$idx" -
sleep 0.5
input long_press_release
echo "play-to-sim: played $(basename "$wav") into '$dev_name' (index $idx)"
