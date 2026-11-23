#!/usr/bin/env python3
"""Post each fixture WAV to /stt as 3200 B frames + "end", print per-phrase text and overall WER %.

Tiny word-level Levenshtein (no jiwer: licence not checked). Exit 0 when WER <= MAX_WER (default 15).
"""
import asyncio, json, os, re, sys
import websockets

HERE = os.path.dirname(os.path.abspath(__file__))
URL = os.environ.get("STT_URL", "ws://127.0.0.1:18787/stt")

def glr_token():
    """Per-install token (F5): GLR_TOKEN env, else backend/.env. Never printed."""
    if os.environ.get("GLR_TOKEN"):
        return os.environ["GLR_TOKEN"]
    try:
        for line in open(os.path.join(HERE, "..", "backend", ".env")):
            if line.startswith("GLR_TOKEN="):
                return line.split("=", 1)[1].strip()
    except OSError:
        pass
    return ""

if "token=" not in URL and glr_token():
    URL += ("&" if "?" in URL else "?") + "token=" + glr_token()
MAX_WER = float(os.environ.get("MAX_WER", "15"))
FRAME = 3200

def norm(s):
    return re.sub(r"[^a-z0-9' ]+", " ", s.lower()).split()

def edit_distance(a, b):
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1]

async def transcribe(pcm):
    async with websockets.connect(URL, max_size=None, open_timeout=10) as ws:
        for i in range(0, len(pcm), FRAME):
            await ws.send(pcm[i:i + FRAME])
        await ws.send("end")
        msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=int(os.environ.get("STT_TIMEOUT", "60"))))
    if msg.get("type") != "final":
        raise RuntimeError("stt error: " + str(msg.get("error")))
    return msg.get("text", "")

async def main():
    rows = [l.rstrip("\n").split("\t", 1) for l in open(os.path.join(HERE, "fixtures", "expected.tsv"), encoding="utf-8")]
    only = os.environ.get("PHRASES")  # e.g. "phrase01 phrase02"
    if only:
        rows = [r for r in rows if r[0] in only.split()]
    errors = words = 0
    for name, expected in rows:
        pcm = open(os.path.join(HERE, "fixtures", name + ".wav"), "rb").read()[44:]
        got = await transcribe(pcm)
        ref, hyp = norm(expected), norm(got)
        d = edit_distance(ref, hyp)
        errors += d
        words += len(ref)
        print(f"{name} errors={d}/{len(ref)} got={got!r}")
    wer = 100.0 * errors / max(words, 1)
    print(f"WER {wer:.1f}%  ({errors}/{words} words)")
    print("WER_OK" if wer <= MAX_WER else f"WER_FAIL (> {MAX_WER:g}%)")
    return 0 if wer <= MAX_WER else 1

if __name__ == "__main__":
    try:
        sys.exit(asyncio.run(main()))
    except (OSError, RuntimeError, asyncio.TimeoutError) as e:
        print(f"WER_ERROR {type(e).__name__}: {e}")
        sys.exit(2)
