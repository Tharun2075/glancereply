# Changelog

All notable changes to GlanceReply. Versions follow [Semantic Versioning](https://semver.org/).

## [0.2.0] - 2026-12-06

Free and open-source release. Source only: build your own private `.ehpk` with `./setup.sh` (it holds your own token and LAN address, so no shared build is published).

### Added
- **Demo mode** (`cd app && npm run demo`): built-in sample chats in the Even Hub simulator. No backend, no Telegram, no Claude, no keys, nothing sent. A Privacy screen says so.
- **`./setup.sh`**: checks macOS, Node >= 22.12, Homebrew, whisper-cpp and the speech model (`--check` only checks); installs packages, stores your Telegram and Claude keys in the macOS keychain at hidden prompts, makes a per-install token, writes your Mac's LAN address and packs a private build. Every failed check prints a `Fix:` line. Tests in `test/setup.test.sh`.
- **Demo media**: a 30 s captioned clip (`docs/demo-30s.mp4`) and a GIF (`docs/demo.gif`) recorded from the simulator in demo mode, with the scripts that make them (`app/dev/video/`).
- **Backend log `bad_origin`**: a refused origin is logged, so you can add the one the Even app uses to `GLANCEREPLY_ORIGINS`.
- `CHANGELOG.md`, landing page `docs/index.html`, `TOPICS.txt`.

### Changed
- `app/app.json`: version 0.2.0 and `supported_languages`.
- The app reads the backend address from `VITE_GLR_HOST` and accepts only a bare host or IP (no scheme, port or path).
- README rewritten: what it is in the first lines, notices up front (Telegram API, AI drafts, privacy, Telegram login risk), 1-minute demo, setup in 10 minutes, gestures, privacy, the local-backend pattern for other Even Hub apps, troubleshooting.

### Not in this release
- No prebuilt `.ehpk` (it would carry someone's token and LAN address).
- Plain HTTP/WebSocket on your home Wi-Fi with a per-install token; TLS on the LAN is not done yet.
- Not yet checked on real G2 glasses for this version: the webview origin and the items marked OPEN in the readiness list.

## [0.1.0] - 2026-11

First version, built for the Even Realities Heads Up Hackathon: one chat card on the G2 HUD, three Claude drafts with a "check facts" flag, 5 s cancel and 60 s take-back, whisper.cpp dictation on your Mac.

[0.2.0]: https://github.com/Tharun2075/glancereply/releases/tag/v0.2.0
[0.1.0]: https://github.com/Tharun2075/glancereply/releases/tag/v0.1.0
