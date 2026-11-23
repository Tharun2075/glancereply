#!/usr/bin/env bash
# Simulator end-to-end spike (BUILD-SPEC §13/§14). Prints CARD_OK EVENTS_OK STT_OK SIM_MIC_OK.
#
# Env: APP_URL     vite URL of the app (required unless STUB=1)
#      BACKEND     backend base URL (default http://127.0.0.1:18787; fixed port, never moved)
#      STUB=1      start spike/stub-backend.py and spike/stub-app (harness self-test)
#      EVENT_RE    console pattern per action, %s = action name (default '\[event\] %s')
#      READY_RE    extra console pattern to wait for before input (e.g. '\[glancereply\] screen card')
#      MIC_PREP    actions sent before the mic test, then READY_RE is awaited again (real app: 'click' leaves 'Cancelled')
#      MIN_FRAMES  audioPcm console lines needed for SIM_MIC_OK (default 10)
set -uo pipefail
set -m # job control: every background job gets its own process group

here="$(cd "$(dirname "$0")" && pwd)"
BACKEND="${BACKEND:-http://127.0.0.1:18787}"
SIM_VERSION="0.9.5"
EVENT_RE="${EVENT_RE:-\\[event\\] %s}"
MIN_FRAMES="${MIN_FRAMES:-10}"
out="$here/out/run-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$out"
cursor="$out/console.cursor"
console_log="$out/console.log"
: > "$console_log"
echo 0 > "$cursor"
pids=()
fail=0

# shellcheck disable=SC2329 # invoked via trap
cleanup() {
  local p
  for p in "${pids[@]:-}"; do
    [ -n "$p" ] && kill -- "-$p" 2> /dev/null
  done
  sleep 0.5
  for p in "${pids[@]:-}"; do
    [ -n "$p" ] && kill -9 -- "-$p" 2> /dev/null
  done
  return 0
}
trap cleanup EXIT
trap 'exit 130' INT TERM

die() { echo "SPIKE_ABORT $*" >&2; exit 2; }

free_port() {
  python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])'
}

# wait_for <what> <deadline_s> <cmd...>: poll every 0.5 s until cmd succeeds or the deadline passes
wait_for() {
  local what="$1" deadline="$2"
  shift 2
  local end=$((SECONDS + deadline))
  while [ "$SECONDS" -lt "$end" ]; do
    if "$@" > /dev/null 2>&1; then return 0; fi
    sleep 0.5
  done
  echo "wait_for timeout (${deadline}s): $what" >&2
  return 1
}

report() { # report <name> <ok|msg>
  if [ "$2" = ok ]; then
    echo "$1_OK"
  elif [[ "$2" == SKIPPED* ]]; then
    echo "$1_OK $2"
  else
    echo "$1_FAIL $2"
    fail=1
  fi
}

# --- console: page with since_id, cursor kept in a file, audioPcm lines cut to 120 chars
poll_console() {
  local since raw="$out/console.raw.json"
  since="$(cat "$cursor")"
  curl -fsS "http://127.0.0.1:$aport/api/console?since_id=$since" -o "$raw" 2> /dev/null || return 1
  python3 -I - "$raw" "$cursor" >> "$console_log" << 'PY'
import json, sys
raw, cur = sys.argv[1], sys.argv[2]
d = json.load(open(raw))
items = d if isinstance(d, list) else d.get("entries", d.get("logs", []))
last = int(open(cur).read().strip() or 0)
for e in items:
    last = max(last, int(e.get("id", 0)))
    m = str(e.get("message", "")).replace("\n", " ")
    print(m[:120] if "audioPcm" in m else m)
open(cur, "w").write(str(last))
PY
}
# shellcheck disable=SC2329 # invoked via wait_for
console_has() { poll_console; grep -Eq -- "$1" "$console_log"; }

send_input() { # send_input <action>  (JSON through a file, not argv)
  printf '{"action":"%s"}' "$1" > "$out/input.json"
  curl -fsS -X POST -H 'Content-Type: application/json' --data-binary "@$out/input.json" \
    "http://127.0.0.1:$aport/api/input" > /dev/null
}

# --- 1. backend (F5: every route wants the per-install token; env or backend/.env, never printed)
GLR_TOKEN="${GLR_TOKEN:-$(sed -n 's/^GLR_TOKEN=//p' "$here/../backend/.env" 2> /dev/null | head -1)}"
export GLR_TOKEN
hdr=(-H "x-glr-token: $GLR_TOKEN")
if [ "${STUB:-0}" = 1 ]; then
  python3 -c 'import socket,sys; s=socket.socket(); sys.exit(0 if s.connect_ex(("127.0.0.1",18787))==0 else 1)' &&
    die "port 18787 is busy; stop the process on it first"
  STUB_PORT=18787 python3 "$here/stub-backend.py" > "$out/backend.log" 2>&1 &
  pids+=($!)
fi
wait_for "backend $BACKEND/health" 15 curl -fsS "${hdr[@]}" "$BACKEND/health" || die "backend not answering at $BACKEND"
curl -fsS "${hdr[@]}" "$BACKEND/health" -o "$out/health.json"
stub_backend=0
grep -q '"stub"' "$out/health.json" && stub_backend=1

# --- 2. app page
if [ "${STUB:-0}" = 1 ]; then
  [ -d "$here/stub-app/node_modules" ] || die "run 'npm install' in spike/stub-app first"
  vport="$(free_port)"
  (cd "$here/stub-app" && exec npx vite --port "$vport" --strictPort --host 127.0.0.1) > "$out/vite.log" 2>&1 &
  pids+=($!)
  APP_URL="http://127.0.0.1:$vport/"
  wait_for "vite $APP_URL" 40 curl -fsS "$APP_URL" || die "vite did not start (see $out/vite.log)"
fi
[ -n "${APP_URL:-}" ] || die "APP_URL not set (or use STUB=1)"

# --- 3. simulator with BlackHole 2ch as its input (UID found at runtime)
sim=(npx -y "@evenrealities/evenhub-simulator@$SIM_VERSION")
aid="$("${sim[@]}" --list-audio-input-devices 2> /dev/null | sed -n 's/^ *\(coreaudio:[^ ]*\) *BlackHole 2ch.*/\1/p' | head -1)"
[ -n "$aid" ] || die "BlackHole 2ch not listed by the simulator"
aport="$(free_port)"
"${sim[@]}" --automation-port "$aport" --aid "$aid" --no-glow "$APP_URL" > "$out/simulator.log" 2>&1 &
pids+=($!)
wait_for "simulator ping" 60 curl -fsS "http://127.0.0.1:$aport/api/ping" || die "simulator did not start (see $out/simulator.log)"
echo "spike: app=$APP_URL sim-automation=$aport aid=$aid out=$out"

wait_for "[glancereply] ready in console" 60 console_has '\[glancereply\] ready' || die "app never logged '[glancereply] ready'"
# READY_RE: optional extra console line to wait for (real app: '\[glancereply\] screen card', so input lands on a card)
if [ -n "${READY_RE:-}" ]; then
  wait_for "console shows $READY_RE" 60 console_has "$READY_RE" || die "app never logged '$READY_RE'"
fi

# --- CARD_OK: glasses screenshot is 576x288
curl -fsS "http://127.0.0.1:$aport/api/screenshot/glasses" -o "$out/card.png" 2> /dev/null
w="$(sips -g pixelWidth "$out/card.png" 2> /dev/null | awk '/pixelWidth/ {print $2}')"
h="$(sips -g pixelHeight "$out/card.png" 2> /dev/null | awk '/pixelHeight/ {print $2}')"
if [ "${w:-0}" = 576 ] && [ "${h:-0}" = 288 ]; then report CARD ok; else report CARD "screenshot ${w:-?}x${h:-?}, want 576x288"; fi

# --- EVENTS_OK: all 6 actions seen in the console
missing=""
for act in click double_click up down long_press long_press_release; do
  # shellcheck disable=SC2059
  pat="$(printf "$EVENT_RE" "$act")"
  if [ "$act" = long_press ]; then pat="$pat([^_]|\$)"; fi
  # long_press opens the mic: keep it short, release straight away
  send_input "$act" || { missing="$missing $act(post-failed)"; continue; }
  wait_for "console shows $act" 10 console_has "$pat" || missing="$missing $act"
  [ "$act" = long_press ] && sleep 0.3
done
if [ -z "$missing" ]; then report EVENTS ok; else report EVENTS "not seen:$missing"; fi

# --- SIM_MIC_OK: play a WAV into BlackHole while long_press is held; frames must show up
if [ -n "${MIC_PREP:-}" ]; then
  n0="$(grep -Ec -- "${READY_RE:-x^}" "$console_log")"
  for act in $MIC_PREP; do send_input "$act" || die "MIC_PREP $act post failed"; sleep 0.5; done
  # shellcheck disable=SC2329 # invoked via wait_for
  ready_again() { poll_console; [ "$(grep -Ec -- "$READY_RE" "$console_log")" -gt "$n0" ]; }
  [ -z "${READY_RE:-}" ] || wait_for "console shows $READY_RE again" 30 ready_again || die "app did not return to '$READY_RE' after MIC_PREP"
fi
before="$(grep -c audioPcm "$console_log")"
AUTOMATION_PORT="$aport" "$here/play-to-sim.sh" "$here/fixtures/phrase01.wav" > "$out/play.log" 2>&1
sleep 1
poll_console
frames=$(($(grep -c audioPcm "$console_log") - before))
echo "spike: audioPcm console lines during playback: $frames"
if [ "$frames" -ge "$MIN_FRAMES" ]; then report SIM_MIC ok; else report SIM_MIC "only $frames audioPcm lines, want >= $MIN_FRAMES (see $out/play.log)"; fi

# --- STT_OK: fixture phrase through the real /stt
if [ "$stub_backend" = 1 ]; then
  report STT "SKIPPED-no-backend (stub /stt)"
else
  if STT_URL="ws://${BACKEND#http://}/stt" PHRASES=phrase01 MAX_WER=0 python3 "$here/wer.py" > "$out/stt.log" 2>&1; then
    report STT ok
  else
    report STT "$(tail -1 "$out/stt.log")"
  fi
fi

echo "spike: artefacts in $out"
exit "$fail"
