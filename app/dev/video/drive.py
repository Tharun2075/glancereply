import json, pathlib, re, sys, time, urllib.request
W = pathlib.Path(sys.argv[1]); SIM = f"http://127.0.0.1:{sys.argv[2]}"; RAW = W / "raw"; RAW.mkdir(exist_ok=True)
LOG = open(W / "screens.txt", "a"); last = 0
def post(o): urllib.request.urlopen(urllib.request.Request(f"{SIM}/api/input", json.dumps(o).encode(), {"content-type": "application/json"}), timeout=10).read()
def act(a): post({"action": a}); time.sleep(0.5)
def poke(): post({"action": "up"})
def screens():
    global last
    d = json.load(urllib.request.urlopen(f"{SIM}/api/console?since_id={last}", timeout=10)); d = d if isinstance(d, list) else d.get("entries", [])
    out = []
    for x in d:
        last = max(last, x["id"])
        if "[glancereply] screen" in x["message"]: out.append(x["message"].split("screen ", 1)[1]); print(out[-1], file=LOG, flush=True)
    return out
def wait(rx, t=20, keep=False):
    end = time.time() + t
    while time.time() < end:
        if keep: poke()
        for s in screens():
            if re.search(rx, s): time.sleep(0.4); return s
        time.sleep(0.2)
    raise SystemExit(f"timeout waiting for {rx}")
def shot(name): (RAW / f"{name}.png").write_bytes(urllib.request.urlopen(f"{SIM}/api/screenshot/glasses", timeout=10).read()); print(name)
wait("^card", 60); time.sleep(1); shot("01-card")
act("down"); wait("^card"); shot("02-draft2")
act("up"); wait("^card"); shot("03-draft1")
act("click"); wait("^sending"); poke(); time.sleep(0.3); shot("04-sending")
wait("^sent", 10, keep=True); shot("05-sent")
act("double_click"); wait("[Tt]aken|back", 10, keep=True); shot("06-takenback")
try:
    act("click"); wait("^card", 10, keep=True); shot("07-card2")
    post({"action": "long_press"}); wait("dictat|listen|speak", 8, keep=False); time.sleep(1.2); shot("08-dictating")
    post({"action": "long_press_release"}); wait("transcript|running", 10, keep=True); shot("09-transcript")
except SystemExit as e: print("optional part stopped:", e)
