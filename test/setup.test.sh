#!/usr/bin/env bash
# Tests for ./setup.sh with stub tools on PATH; touches no keychain, no network, nothing outside a temp folder.
#   bash test/setup.test.sh
set -u
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_BIN="$(command -v node)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
pass=0; failed=0
t() { if eval "$2"; then pass=$((pass + 1)); else failed=$((failed + 1)); printf 'FAIL  %s\n' "$1"; fi; }

# stub <dir> <name> <stdout>: a fake command that prints a line
stub() { mkdir -p "$1"; printf '#!/bin/sh\necho "%s"\n' "$3" >"$1/$2"; chmod +x "$1/$2"; }

# a fake tool box: macOS, given node version, brew, whisper-cli
toolbox() {
  local d="$TMP/$1"; rm -rf "$d"; mkdir -p "$d"
  stub "$d" uname "${UNAME:-Darwin}"; stub "$d" sw_vers "15.1"
  [[ -n "${NODEV:-}" ]] && stub "$d" node "$NODEV"
  [[ -z "${NOBREW:-}" ]] && stub "$d" brew ok
  [[ -z "${NOWHISPER:-}" ]] && stub "$d" whisper-cli ok
  printf '%s' "$d"
}
model="$TMP/ggml-base.en.bin"; printf 'x' >"$model"
check() { PATH="$1:/bin:/usr/bin" WHISPER_MODEL="${MODEL:-$model}" bash "$REPO/setup.sh" --check >"$TMP/out" 2>&1; echo $? >"$TMP/rc"; }
rc() { cat "$TMP/rc"; }
has() { grep -qF -- "$1" "$TMP/out"; }

# version_ge
source "$REPO/setup.sh"
t "22.12.0 >= 22.12" 'version_ge v22.12.0 22.12'
t "24.1 >= 22.12" 'version_ge v24.1.0 22.12'
t "22.11.9 < 22.12" '! version_ge v22.11.9 22.12'
t "20 < 22.12" '! version_ge v20.0.0 22.12'

# --check: everything present
NODEV=v24.11.1 check "$(NODEV=v24.11.1 toolbox all)"
t "--check passes with all tools" '[[ $(rc) == 0 ]] && has "ok    Node.js v24.11.1" && has "ok    whisper.cpp"'
# old node
NODEV=v20.1.0 check "$(NODEV=v20.1.0 toolbox oldnode)"
t "--check names an old Node" '[[ $(rc) == 1 ]] && has "older than 22.12" && has "Fix: brew upgrade node"'
# no node
check "$(toolbox nonode)"
t "--check names a missing Node" '[[ $(rc) == 1 ]] && has "Node.js not found" && has "Fix: brew install node"'
# no whisper, no brew
check "$(NODEV=v24.1.0 NOWHISPER=1 NOBREW=1 toolbox nowhisper)"
t "--check names whisper-cpp and Homebrew" '[[ $(rc) == 1 ]] && has "Fix: brew install whisper-cpp" && has "Fix: install it from https://brew.sh"'
# no model
MODEL="$TMP/none.bin" check "$(NODEV=v24.1.0 toolbox nomodel)"
t "--check names the missing model" '[[ $(rc) == 1 ]] && has "whisper model missing" && has "huggingface.co/ggerganov/whisper.cpp"'
# not macOS
check "$(UNAME=Linux NODEV=v24.1.0 toolbox linux)"
t "--check refuses non-macOS" '[[ $(rc) == 1 ]] && has "not macOS"'
# unknown option
bash "$REPO/setup.sh" --bogus >"$TMP/out" 2>&1; echo $? >"$TMP/rc"
t "unknown option exits 2 with a Fix" '[[ $(rc) == 2 ]] && has "Fix: ./setup.sh [--check|--no-pack]"'

# check_ehpk: under and over 10 MB
printf 'x' >"$TMP/small.ehpk"
t "small .ehpk passes" 'check_ehpk "$TMP/small.ehpk" >/dev/null'
dd if=/dev/zero of="$TMP/big.ehpk" bs=1048576 count=11 2>/dev/null
t "11 MB .ehpk fails" '! check_ehpk "$TMP/big.ehpk" >/dev/null'
t "missing .ehpk fails" '! check_ehpk "$TMP/none.ehpk" >/dev/null'

# set_env: replaces a key, keeps others, file mode 600
f="$TMP/e.env"; printf 'A=1\nB=2\n' >"$f"
set_env "$f" A 9
t "set_env replaces one key" '[[ "$(sort "$f" | tr "\n" " ")" == "A=9 B=2 " ]]'
t "set_env file is private (600)" '[[ "$(stat -f %Lp "$f")" == 600 ]]'

# step_network on a copy of the repo files: LAN address goes to app/.env.local, backend/.env, config.json, app.local.json
R="$TMP/repo"; mkdir -p "$R/backend/scripts" "$R/app"
cp "$REPO/backend/scripts/setup-token.sh" "$R/backend/scripts/"; cp "$REPO/backend/config.example.json" "$R/backend/"
cp "$REPO/app/app.json" "$R/app/"
( ROOT="$R"; PATH="$(dirname "$NODE_BIN"):$PATH"; step_network 192.168.1.50 >"$TMP/out" 2>&1 )
t "app/.env.local gets VITE_GLR_HOST and a token" 'grep -qx "VITE_GLR_HOST=192.168.1.50" "$R/app/.env.local" && grep -qE "^VITE_GLR_TOKEN=[0-9a-f]{48}$" "$R/app/.env.local"'
t "backend/.env gets the bare address (Host check drops the port)" 'grep -qx "GLANCEREPLY_HOSTS=192.168.1.50" "$R/backend/.env"'
t "config.json host is the LAN address" '"$NODE_BIN" -e "process.exit(require(process.argv[1]).host===\"192.168.1.50\"?0:1)" "$R/backend/config.json"'
t "app.local.json whitelist has the LAN origins" 'grep -q "http://192.168.1.50:18787" "$R/app/app.local.json" && grep -q "ws://192.168.1.50:18787" "$R/app/app.local.json" && ! grep -q 127.0.0.1 "$R/app/app.local.json"'
t "committed app.json is unchanged" 'cmp -s "$REPO/app/app.json" "$R/app/app.json"'
t "no token printed" '! grep -qE "[0-9a-f]{48}" "$TMP/out"'

# the repo keeps private builds out of git
t ".gitignore covers .ehpk, app.local.json, .env.local" '(cd "$REPO" && git check-ignore -q app/glancereply.ehpk && git check-ignore -q app/app.local.json && git check-ignore -q app/.env.local)'

printf '%d passed, %d failed\n' "$pass" "$failed"
[[ $failed == 0 ]]
