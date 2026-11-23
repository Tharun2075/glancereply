# How to test GlanceReply end to end

All scripts live in `spike/`. Run them from `spike/`. Output goes to `spike/out/run-<timestamp>/` (gitignored).

## Needs
- macOS desktop session (the Even simulator is a GUI app), node, ffmpeg, python3 with `websockets`, curl, sips.
- BlackHole 2ch installed and used as the simulator input (`--aid coreaudio:<UID>`, found automatically).
- Port 18787 free (the backend port). All other ports are picked at run time.

## 1. Full spike
```
cd spike
STUB=1 ./run-spike.sh          # stub backend + bundled stub app
APP_URL=http://127.0.0.1:5173 ./run-spike.sh   # real app already running, real backend on 18787
```
Prints `CARD_OK`, `EVENTS_OK`, `SIM_MIC_OK`, `STT_OK` (or `STT_OK SKIPPED-no-backend` when /stt is the stub). Exit 0 = all passed.

Env vars: `APP_URL`, `BACKEND`, `STUB=1`, `EVENT_RE` (console pattern per action, default `\[event\] %s`, `%s` = click, double_click, up, down, long_press, long_press_release), `MIN_FRAMES` (audioPcm lines needed, default 10).

The app under test must log `[glancereply] ready` when started and `[event] <action>` for every input, and open the mic only on long_press. If it logs differently, set `EVENT_RE`.

## 2. WER of the STT backend
```
./wer.sh                         # all 10 phrases against ws://127.0.0.1:18787/stt
PHRASES=phrase01 MAX_WER=0 ./wer.sh
STT_URL=ws://127.0.0.1:18787/stt STT_TIMEOUT=30 ./wer.sh
```
Sends 3200-byte frames then `end`, scores against `fixtures/expected.tsv`, prints `WER x.x%` and `WER_OK` (gate: MAX_WER, default 15) or `WER_FAIL`. Exit 0/1/2 = pass/fail/error.

## 3. Play a WAV into the simulator
```
AUTOMATION_PORT=<port> ./play-to-sim.sh fixtures/phrase01.wav
```
Holds long_press, plays into BlackHole 2ch, releases. Without `AUTOMATION_PORT` it only plays audio.

## 4. Regenerate fixtures
```
./fixtures/make-fixtures.sh
```
Uses macOS `say` (Samantha) then ffmpeg to 16 kHz mono s16le with a bare 44-byte header, plus `noise.wav`. The stub backend maps audio to text by sha1, so regenerate and the stub still works.

## Known limits
- Real-backend STT and real-whisper WER are only meaningful against the real backend; the stub echoes expected text.
- The synthetic voice sets the accuracy ceiling.
- The simulator cannot inject audio itself; BlackHole is the only path.
