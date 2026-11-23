#!/usr/bin/env bash
# Creates the per-install GLR_TOKEN in backend/.env and mirrors it to app/.env.local. Idempotent; never prints the token.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
env_file="$here/.env"
app_env="$here/../app/.env.local"
umask 077
touch "$env_file"; chmod 600 "$env_file"
tok="$(grep -E '^GLR_TOKEN=.+' "$env_file" | tail -1 | cut -d= -f2- || true)"
if [ -z "$tok" ]; then
  tok="$(openssl rand -hex 24)"
  sed -i.bak '/^GLR_TOKEN=/d' "$env_file" && rm -f "$env_file.bak"
  printf 'GLR_TOKEN=%s\n' "$tok" >> "$env_file"
fi
mkdir -p "$(dirname "$app_env")"
touch "$app_env"; chmod 600 "$app_env"
sed -i.bak '/^VITE_GLR_TOKEN=/d' "$app_env" && rm -f "$app_env.bak"
printf 'VITE_GLR_TOKEN=%s\n' "$tok" >> "$app_env"
echo "token ready"
