#!/usr/bin/env python3
"""Spike stub backend: /health, /card, /stats over HTTP and a /stt WebSocket.

/stt answers type "final" with the expected text of the fixture whose PCM it recognises
(sha1 of the bytes), "" for anything else (noise). Only for harness self-tests.
"""
import asyncio, hashlib, json, os, sys
from http import HTTPStatus
import websockets
from websockets.http11 import Response
from websockets.datastructures import Headers

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = int(os.environ.get("STUB_PORT", "18787"))
STATS = {"sessions": 0, "last_bytes": 0, "last_frames": 0, "last_peak": 0}
KNOWN = {}

def load_fixtures():
    tsv = os.path.join(HERE, "fixtures", "expected.tsv")
    if not os.path.exists(tsv):
        return
    for line in open(tsv, encoding="utf-8"):
        name, _, text = line.rstrip("\n").partition("\t")
        wav = os.path.join(HERE, "fixtures", name + ".wav")
        if name and os.path.exists(wav):
            KNOWN[hashlib.sha1(open(wav, "rb").read()[44:]).hexdigest()] = text

def http_json(code, obj):
    body = json.dumps(obj).encode()
    h = Headers([("Content-Type", "application/json"), ("Access-Control-Allow-Origin", "*"),
                 ("Content-Length", str(len(body)))])
    return Response(code, HTTPStatus(code).phrase, h, body)

def process_request(conn, request):
    if request.headers.get("Upgrade", "").lower() == "websocket":
        return None
    path = request.path.split("?")[0]
    if path == "/health":
        return http_json(200, {"ok": True, "stub": True})
    if path == "/card":
        return http_json(200, {"empty": True})
    if path == "/stats":
        return http_json(200, STATS)
    return http_json(404, {"error": "not_found"})

async def stt(ws):
    buf = bytearray()
    frames = 0
    async for msg in ws:
        if isinstance(msg, (bytes, bytearray)):
            buf += msg
            frames += 1
        elif msg == "end":
            peak = max((abs(int.from_bytes(buf[i:i + 2], "little", signed=True))
                        for i in range(0, len(buf) - 1, 2 * 16)), default=0)
            STATS.update(sessions=STATS["sessions"] + 1, last_bytes=len(buf),
                         last_frames=frames, last_peak=peak)
            text = KNOWN.get(hashlib.sha1(bytes(buf)).hexdigest(), "")
            await ws.send(json.dumps({"type": "final", "bytes": len(buf), "text": text}))
            buf = bytearray()
            frames = 0

async def main():
    load_fixtures()
    async with websockets.serve(stt, "127.0.0.1", PORT, process_request=process_request,
                                max_size=None):
        print(f"[stub-backend] listening 127.0.0.1:{PORT}", flush=True)
        await asyncio.Future()

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        sys.exit(0)
