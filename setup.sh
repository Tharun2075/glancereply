#!/usr/bin/env bash
# GlanceReply one-time setup for macOS: checks tools, stores YOUR OWN Telegram and Claude keys in the
# macOS keychain, points the app at this Mac's LAN address and packs a private glancereply.ehpk.
# Nothing here is sent anywhere; secrets are never printed, never written to a file.
#
#   ./setup.sh            full setup (asks before each step that changes something)
#   ./setup.sh --check    only check the tools and say what is missing
#   ./setup.sh --no-pack  everything except building the .ehpk
#
# Every failure ends with a "Fix:" line.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE_MIN="22.12"
PORT="${PORT:-18787}"
EHPK_MAX_BYTES=$((10 * 1024 * 1024))
EVENHUB_CLI="@evenrealities/evenhub-cli@0.3.1"
MODEL_URL="https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin"

ok()   { printf '  ok    %s\n' "$*"; }
fail() { printf '  FAIL  %s\n        Fix: %s\n' "$1" "$2"; }
note() { printf '%s\n' "$*"; }

# version_ge A B: true when version A >= B (dotted numbers, leading "v" allowed)
version_ge() {
  local a="${1#v}" b="${2#v}" i x y
  IFS=. read -r -a A <<<"$a"; IFS=. read -r -a B <<<"$b"
  for i in 0 1 2; do
    x="${A[$i]:-0}"; y="${B[$i]:-0}"; x="${x%%[!0-9]*}"; y="${y%%[!0-9]*}"
    (( ${x:-0} > ${y:-0} )) && return 0
    (( ${x:-0} < ${y:-0} )) && return 1
  done
  return 0
}

check_macos() {
  if [[ "$(uname -s 2>/dev/null)" == "Darwin" ]] && command -v sw_vers >/dev/null 2>&1; then
    ok "macOS $(sw_vers -productVersion 2>/dev/null)"
  else
    fail "not macOS (the keychain and whisper-cpp setup here are macOS only)" "run GlanceReply's backend on a Mac"
    return 1
  fi
}

check_node() {
  if ! command -v node >/dev/null 2>&1; then
    fail "Node.js not found" "brew install node   (needs $NODE_MIN or newer)"; return 1
  fi
  local v; v="$(node --version 2>/dev/null)"
  if version_ge "$v" "$NODE_MIN"; then ok "Node.js $v"; else
    fail "Node.js $v is older than $NODE_MIN" "brew upgrade node"; return 1
  fi
}

check_brew() {
  if command -v brew >/dev/null 2>&1; then ok "Homebrew"; else
    fail "Homebrew not found" 'install it from https://brew.sh'; return 1
  fi
}

check_whisper() {
  if command -v "${WHISPER_CLI:-whisper-cli}" >/dev/null 2>&1; then ok "whisper.cpp (whisper-cli)"; else
    fail "whisper-cli not found (speech to text on this Mac)" "brew install whisper-cpp"; return 1
  fi
}

check_model() {
  local m="${WHISPER_MODEL:-$ROOT/backend/models/ggml-base.en.bin}"
  if [[ -s "$m" ]]; then ok "whisper model $(basename "$m")"; else
    fail "whisper model missing ($m)" "mkdir -p backend/models && curl -L -o backend/models/ggml-base.en.bin $MODEL_URL"; return 1
  fi
}

run_checks() {
  local bad=0
  note "Checking tools"
  check_macos || bad=1
  check_node || bad=1
  check_brew || bad=1
  check_whisper || bad=1
  check_model || bad=1
  return $bad
}

# lan_ip: this Mac's address on the home network (Wi-Fi first)
lan_ip() {
  local ifc ip
  for ifc in en0 en1 en2; do
    ip="$(ipconfig getifaddr "$ifc" 2>/dev/null || true)"
    [[ -n "$ip" ]] && { printf '%s\n' "$ip"; return 0; }
  done
  return 1
}

ask_yes() { local r; read -r -p "$1 [y/N] " r; [[ "$r" == [yY]* ]]; }

have_secret() { security find-generic-password -s "$1" -a "$2" >/dev/null 2>&1; }

# put_secret SERVICE ACCOUNT VALUE: the value goes to `security -i` on stdin, never on the command line
put_secret() {
  printf 'add-generic-password -U -s "%s" -a "%s" -w "%s"\n' "$1" "$2" "$3" | security -i >/dev/null
}

# set_env FILE KEY VALUE: replace or add KEY=VALUE, file kept private
set_env() {
  local f="$1" k="$2" v="$3"
  umask 077; touch "$f"; chmod 600 "$f"
  sed -i.bak "/^${k}=/d" "$f" && rm -f "$f.bak"
  printf '%s=%s\n' "$k" "$v" >>"$f"
}

step_install() {
  note "Installing packages (npm ci)"
  (cd "$ROOT/backend" && npm ci --no-audit --no-fund >/dev/null) || { fail "npm ci in backend" "cd backend && npm ci"; return 1; }
  (cd "$ROOT/app" && npm ci --no-audit --no-fund >/dev/null) || { fail "npm ci in app" "cd app && npm ci"; return 1; }
  ok "packages"
}

step_model() {
  check_model >/dev/null && return 0
  if ask_yes "Download the whisper.cpp English base model (about 150 MB, MIT)?"; then
    mkdir -p "$ROOT/backend/models"
    curl -fL --progress-bar -o "$ROOT/backend/models/ggml-base.en.bin" "$MODEL_URL" && ok "whisper model"
  fi
}

step_keys() {
  note ""
  note "Your own keys (stored only in the macOS keychain on this Mac)"
  if have_secret telegram-api owner && ! ask_yes "Telegram api_id/api_hash already stored. Replace them?"; then
    ok "Telegram api_id/api_hash"
  else
    note "Create a Telegram app at https://my.telegram.org -> API development tools."
    local id hash
    read -r -p "  api_id (digits): " id
    [[ "$id" =~ ^[0-9]{3,12}$ ]] || { fail "api_id must be digits" "copy App api_id from my.telegram.org"; return 1; }
    read -r -s -p "  api_hash (hidden): " hash; echo
    [[ "$hash" =~ ^[0-9a-f]{32}$ ]] || { fail "api_hash must be 32 hex characters" "copy App api_hash from my.telegram.org"; return 1; }
    put_secret telegram-api owner "$id:$hash" && ok "Telegram api_id/api_hash stored"
    unset id hash
  fi
  if have_secret glancereply-api glancereply; then
    ok "Claude API key"
  else
    local key
    read -r -s -p "  Claude API key from https://console.anthropic.com (hidden, Enter to skip): " key; echo
    if [[ -n "$key" && ! "$key" =~ ^[A-Za-z0-9_-]{20,}$ ]]; then
      fail "that does not look like a Claude API key" "copy the whole key (sk-ant-...) from console.anthropic.com"; unset key; return 1
    fi
    if [[ -n "$key" ]]; then put_secret glancereply-api glancereply "$key" && ok "Claude API key stored"; else
      fail "no Claude API key yet" "backend/scripts/secret-put.sh glancereply-api glancereply"
    fi
    unset key
  fi
}

step_network() {
  local ip="$1" host="$1:$PORT"
  note ""
  note "Pointing the app and backend at $ip (your Mac on the home network; kept out of git)"
  "$ROOT/backend/scripts/setup-token.sh" >/dev/null && ok "per-install token (backend/.env, app/.env.local)"
  set_env "$ROOT/app/.env.local" VITE_GLR_HOST "$ip"
  # the backend compares the Host header without its port, so the bare address goes here
  set_env "$ROOT/backend/.env" GLANCEREPLY_HOSTS "$ip"
  ok "app/.env.local and backend/.env"
  local cfg="$ROOT/backend/config.json"
  if [[ ! -f "$cfg" ]]; then
    node -e 'const fs=require("fs");const c=JSON.parse(fs.readFileSync(process.argv[1]));c.host=process.argv[3];fs.writeFileSync(process.argv[2],JSON.stringify(c,null,2)+"\n")' \
      "$ROOT/backend/config.example.json" "$cfg" "$ip" && ok "backend/config.json (add your chat ids to optInChats)"
  else
    node -e 'const fs=require("fs");const c=JSON.parse(fs.readFileSync(process.argv[1]));c.host=process.argv[2];fs.writeFileSync(process.argv[1],JSON.stringify(c,null,2)+"\n")' \
      "$cfg" "$ip" && ok "backend/config.json host"
  fi
  # app.local.json = app.json with this Mac's origins on the network whitelist (gitignored)
  node -e '
    const fs=require("fs");const [src,dst,host]=process.argv.slice(1);
    const s=JSON.stringify(JSON.parse(fs.readFileSync(src))).replaceAll("127.0.0.1:18787",host);
    fs.writeFileSync(dst,JSON.stringify(JSON.parse(s),null,2)+"\n")' \
    "$ROOT/app/app.json" "$ROOT/app/app.local.json" "$host" && ok "app/app.local.json whitelist"
}

# check_ehpk FILE: exists and under 10 MB
check_ehpk() {
  local f="$1" n
  [[ -s "$f" ]] || { fail "no $f" "re-run ./setup.sh"; return 1; }
  n="$(wc -c <"$f" | tr -d ' ')"
  if (( n < EHPK_MAX_BYTES )); then ok "$(basename "$f") $((n / 1024)) KB (limit 10 MB)"; else
    fail "$(basename "$f") is $((n / 1024)) KB, over 10 MB" "remove large files from app/public"; return 1
  fi
}

step_pack() {
  note ""
  note "Building and packing the app"
  (cd "$ROOT/app" && npm run build >/dev/null) || { fail "app build" "cd app && npm run build"; return 1; }
  (cd "$ROOT/app" && npx -y "$EVENHUB_CLI" pack app.local.json dist -o glancereply.ehpk -c >/dev/null) ||
    { fail "evenhub-cli pack" "cd app && npx -y $EVENHUB_CLI pack app.local.json dist -o glancereply.ehpk -c"; return 1; }
  check_ehpk "$ROOT/app/glancereply.ehpk" || return 1
  note "  app/glancereply.ehpk is a PRIVATE build: it holds your token and LAN address. Never share it."
}

main() {
  local mode="full"
  case "${1:-}" in
    --check) mode="check" ;;
    --no-pack) mode="nopack" ;;
    -h|--help) sed -n '2,10p' "$0"; return 0 ;;
    "") ;;
    *) fail "unknown option $1" "./setup.sh [--check|--no-pack]"; return 2 ;;
  esac
  if [[ "$mode" == "check" ]]; then run_checks; return $?; fi
  run_checks || { [[ "${GLR_SETUP_FORCE:-}" == 1 ]] || { note "Fix the items above, then run ./setup.sh again."; return 1; }; }
  step_install || return 1
  step_model
  step_keys || return 1
  local ip
  ip="$(lan_ip)" || { fail "no LAN address found" "join your home Wi-Fi, then run ./setup.sh again"; return 1; }
  step_network "$ip" || return 1
  [[ "$mode" == "nopack" ]] || step_pack || return 1
  note ""
  note "Done. Next:"
  note "  1. cd backend && npm run login     (once: phone number, Telegram code, 2FA)"
  note "  2. put your chat ids in backend/config.json -> optInChats"
  note "  3. cd backend && npm start         (keep it running)"
  note "  4. install app/glancereply.ehpk in the Even app; phone and Mac on the same Wi-Fi"
}

[[ "${BASH_SOURCE[0]}" == "$0" ]] && main "$@"
