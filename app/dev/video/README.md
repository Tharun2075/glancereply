# Demo clip tools

How `docs/demo-30s.mp4` and `docs/demo.gif` were made (simulator, demo mode, no keys):

1. `VITE_GLR_DEMO=1 npx vite --port <vp>` in `app/`, then `npx @evenrealities/evenhub-simulator@0.9.5 --automation-port <ap> http://127.0.0.1:<vp>`.
2. `python3 drive.py <workdir> <ap>` presses the ring/tap through one reply and saves glasses screenshots to `<workdir>/raw/`.
3. In `<workdir>`, `python <repo>/app/dev/video/build.py` (needs Pillow, ffmpeg and the Geist fonts) lays the shots out at 1920x1080 and writes `base.mp4` plus `words.json`.
4. Captions are burned in with our caption tool (`house-captions base.mp4 --words words.json`); the GIF is `ffmpeg` with a 64-colour palette, 800 px wide, 8 fps.

The simulator has no hold gesture, so dictation is not in the clip.
5. `python <repo>/app/dev/video/og.py <repo>/docs/og.png` (in `<workdir>`) makes the 1280x640 link-preview image from the first shot.
