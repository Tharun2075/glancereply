#!/usr/bin/env bash
# Regenerate fixtures: macOS say -> ffmpeg 16 kHz mono s16le WAV, plus expected.tsv and noise.wav.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -f "$tmp"/*.aiff; rmdir "$tmp"' EXIT
phrases=(
  "Send the invoice tonight."
  "Yes, four works for me."
  "I will call you back in ten minutes."
  "Please move the meeting to Friday morning."
  "Thanks, that sounds good."
  "Can you share the address again?"
  "Not today, maybe tomorrow afternoon."
  "I am running five minutes late."
  "Tell Anna the package arrived."
  "Let us talk about the budget next week."
)
: > "$here/expected.tsv"
i=0
for p in "${phrases[@]}"; do
  i=$((i + 1))
  n="$(printf 'phrase%02d' "$i")"
  say -v Samantha -o "$tmp/$n.aiff" "$p"
  ffmpeg -hide_banner -loglevel error -y -i "$tmp/$n.aiff" -map_metadata -1 -fflags +bitexact -flags:a +bitexact -ar 16000 -ac 1 -c:a pcm_s16le "$here/$n.wav"
  printf '%s\t%s\n' "$n" "$p" >> "$here/expected.tsv"
done
ffmpeg -hide_banner -loglevel error -y -f lavfi -i "anoisesrc=d=3:c=white:r=16000:a=0.1" \
  -map_metadata -1 -fflags +bitexact -flags:a +bitexact -ar 16000 -ac 1 -c:a pcm_s16le "$here/noise.wav"
echo "wrote $i phrases + noise.wav in $here"
