# GlanceReply v0.2.0: free and open source

Answer your Telegram chats from **Even Realities G2** smart glasses. Claude writes three short reply drafts, you read one on the HUD and tap to send, or hold to dictate your own with whisper.cpp on your Mac. 5 s to cancel, 60 s to take it back. Everything runs on your own Mac with your own keys. MIT.

**Try it in 1 minute, no glasses, no keys:**

```
git clone https://github.com/Tharun2075/glancereply && cd glancereply/app
npm ci && npm run demo
```

**What is new**
- Demo mode with sample chats in the Even Hub simulator (nothing is sent anywhere).
- `./setup.sh`: checks your tools, stores your keys in the macOS keychain, writes your LAN address and packs your own private build. `./setup.sh --check` only checks.
- A rewritten README, a 30 s demo clip, and a landing page.

**Source only.** There is no `.ehpk` download: a build carries your own backend token and LAN address, so `./setup.sh` makes yours. Upload it as a private build at hub.evenrealities.com.

**Before you use it:** it uses the Telegram API (not affiliated with Telegram). Telegram watches API logins, new accounts more closely; run only one backend per login. The last few messages (up to 5) of each chat you opt in go to the Claude API to rank chats and write drafts; nothing is stored. Use it only on a home Wi-Fi you trust.

Full list: [CHANGELOG.md](../CHANGELOG.md).
