#!/bin/bash
# usage: drive.sh action...   (run from app dir)
read VP AP < dev/out/ports.txt
for a in "$@"; do
  echo "== $a"
  printf '{"action":"%s"}' "$a" > dev/out/input.json
  curl -fsS -X POST -H 'Content-Type: application/json' --data-binary @dev/out/input.json "localhost:$AP/api/input" >/dev/null
  sleep 1.3
  c=$(cat dev/out/cursor.txt)
  curl -s "localhost:$AP/api/console?since_id=$c" | python3 -c "
import sys,json
d=json.load(sys.stdin)['entries']
for e in d:
  m=e['message']
  if 'glancereply' in m: print('  ',m[:170])
if d: open('dev/out/cursor.txt','w').write(str(max(e['id'] for e in d)))"
done
