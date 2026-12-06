# GlanceReply: answer your chats from Even Realities G2 smart glasses

On your own Mac, with your own keys: GlanceReply shows the one chat that needs you on the HUD of your Even Realities G2 AR glasses, offers three AI reply drafts written by Claude, lets you dictate your own reply with whisper.cpp voice dictation on your computer, and gives you 60 s to take a sent message back. Free and open source (MIT).

![GlanceReply on the G2 display: a chat card, a draft, tap to send, then take it back](docs/demo.gif)

**macOS only · bring your own keys** (a Telegram api_id/hash from my.telegram.org and a Claude API key) · **MIT** · no server of ours

> **Uses the Telegram API. Not affiliated with or endorsed by Telegram.**
> **Drafts are AI-written; you read and tap to send.** Nothing goes out without your tap: you get 5 s to cancel and 60 s to take it back.
> **Privacy:** the last few messages (up to 5) of each chat you opted in go to Claude to rank chats and write drafts. GlanceReply stores nothing, and Anthropic does not train on API inputs (see [Privacy](#privacy)).
> **Use at your own risk: Telegram watches API logins**, and new accounts more closely. **Do not run two backends on one login.**

## Try it in 1 minute (no glasses, no keys)

```
git clone https://github.com/Tharun2075/glancereply && cd glancereply/app
npm ci && npm run demo
```

Demo mode opens the Even Hub simulator with built-in sample chats. It does not call Telegram or Claude, it needs no keys, and nothing is ever sent.

## What makes it different

- **Everything runs on your Mac.** The backend is yours: no cloud service, no account with us.
- **Your keys stay in your macOS keychain**, never in files or in the repo.
- **60 s take-back.** A tap starts a 5 s "sending" countdown (double-tap cancels); after it is sent, double-tap takes it back for 60 s.
- **Voice dictation on your machine.** Hold to speak; whisper.cpp turns it into text locally, and no audio leaves the computer.
- **3 drafts per chat, with a "check facts" flag** when a draft has a name, number, time or day that is not in the chat.

## What it looks like

The G2 display is 576 x 288 pixels, monochrome green. One card at a time:

```
Niteesh · Asks if 4:15 works for the…
> Yes, 4:15 works, see you then
  AI draft · hold: speak
1/3 check facts  ring: next  tap: send
```

- Line 1: who, and a one-line gist of what they want.
- Lines 2-3: the selected draft, always in full (wrapped, never cut). A draft that cannot be shown whole cannot be sent.
- Line 4: which draft (1/3), "check facts" when the draft needs a read before sending, and the hints. The ring moves through the drafts, then "Mute 1h", then refresh.

## Set up (about 10 minutes)

You need: macOS, Node.js 22.12 or newer, Homebrew, a Telegram account, a Claude API key, and (for glasses) an Even Realities G2 with the Even app on your phone.

```
git clone https://github.com/Tharun2075/glancereply && cd glancereply
./setup.sh --check     # only checks: macOS, Node >= 22.12, Homebrew, whisper-cpp, speech model
./setup.sh             # installs, stores your keys, writes your LAN address, packs glancereply.ehpk
```

`./setup.sh` installs the packages, offers to install whisper-cpp and download its English base model (about 150 MB, MIT), and asks for your Telegram `apiId:apiHash` and your Claude key at hidden prompts. They go into the macOS keychain. It then makes a per-install token, writes your Mac's LAN address for the glasses, and packs a private build, `app/glancereply.ehpk`. Every failed check prints a `Fix:` line.

Then:

1. **Log in to Telegram once:** `cd backend && npm run login` (phone number, the code Telegram sends you, your 2FA password if you have one). The session is stored in the keychain.
2. **Pick the chats GlanceReply may read:** put the chat ids in `optInChats` in `backend/config.json`, for example `["me", "123456789"]`. `"me"` is Saved Messages; a user or bot id is a plain number; a group id starts with `-100`. Chats not on this list are never read.
3. **Run the backend:** `cd backend && npm start` (logs `ready`). Keep only one backend per Telegram login.
4. **Put it on your glasses:** upload `app/glancereply.ehpk` as a **private build** at [hub.evenrealities.com](https://hub.evenrealities.com) and open it from the Even app on your phone. Your phone and Mac must be on the same Wi-Fi.

To use the simulator instead of glasses: `cd app && npx vite --port 5173`, then `npx @evenrealities/evenhub-simulator@0.9.5 http://127.0.0.1:5173`.

**Never share your `glancereply.ehpk` or `app/dist`.** Your build contains your backend token and your LAN address. Both are gitignored.

<details>
<summary>Manual setup (what setup.sh does, step by step)</summary>

1. `(cd backend && npm ci) && (cd app && npm ci)`
2. `brew install whisper-cpp`, then download `ggml-base.en.bin` from https://huggingface.co/ggerganov/whisper.cpp into `backend/models/`.
3. `backend/scripts/secret-put.sh telegram-api owner` (value `apiId:apiHash`) and `backend/scripts/secret-put.sh glancereply-api glancereply` (your Claude key).
4. `backend/scripts/setup-token.sh` writes a random token to `backend/.env` and `app/.env.local`.
5. `cp backend/config.example.json backend/config.json` and fill in `optInChats`.
6. For glasses: set `VITE_GLR_HOST=<lan-ip>` in `app/.env.local`, `GLANCEREPLY_HOSTS=<lan-ip>` (the bare IP, no port) in `backend/.env`, and `"host": "<lan-ip>"` in `backend/config.json`. Copy `app/app.json` to `app/app.local.json` with the `network` whitelist set to `http://<lan-ip>:18787` and `ws://<lan-ip>:18787`.
7. `cd app && npm run build && npx -y @evenrealities/evenhub-cli@0.3.1 pack app.local.json dist -o glancereply.ehpk -c`

Optional settings in `backend/.env` (see `backend/.env.example`): `PORT`, `GLANCEREPLY_CONFIG`, `GLANCEREPLY_QUIET`, `WHISPER_CLI`, `WHISPER_MODEL`, `GLANCEREPLY_HOSTS`, `GLANCEREPLY_ORIGINS`, `SECRET_GET` (any command that prints a secret for `<service> <account>`; the default reads the macOS keychain).
</details>

## Gestures

| Screen | Ring up / down | Tap | Double-tap | Hold |
|---|---|---|---|---|
| Card | move the selection (up at the top opens Privacy; down past "Mute 1h" refreshes) | send the selected draft, or mute 1h | exit | dictate a reply |
| No card | – | refresh | exit | – |
| Sending (5 s) | – | – | cancel | – |
| Sent (60 s) | – | next card | take the message back | – |
| Dictating | – | – | cancel | release to stop |
| Your transcript | switch raw / tidied text | send | discard | dictate again |
| Privacy | scroll | back to the card | – | – |

## Privacy

- **Opt-in only.** The backend reads message text only from chats in `optInChats`. For ranking and drafts, the last few unread messages (up to 5 per chat) of those chats go to the Claude API. Your dictated text is sent only when you ask to tidy it. Nothing else leaves your computer.
- **Nothing stored, nothing trained on.** Message text is kept in memory only. Logs hold event names, ids and timings, never message text. Claude API inputs are not used for training under Anthropic's commercial terms. There is no server of ours.
- **Voice stays local.** whisper.cpp turns speech into text on your Mac, and the recording is a temporary file removed right away.
- **You always send.** Every draft is labelled "AI draft". Nothing sends without your tap. The 5 s cancel and 60 s take-back are there for mistakes.
- **"check facts"** is a rule-based check (no AI). It flags names, numbers, times or days in a draft that are not in the chat. It can miss things; it is a prompt to read, not a guarantee.
- **Your token and your network.** The app talks to your Mac over plain HTTP/WebSocket on your Wi-Fi, with a per-install token. Use it only on a home network you trust, never on public Wi-Fi. If the token leaks, run `backend/scripts/setup-token.sh` and `./setup.sh` again.
- **Other people's messages.** Their texts in your opted-in chats are processed by Claude on your behalf. Opt in only chats where that is fine for you (GDPR-style data minimisation: only opted-in text, none stored).

## How it works

```
G2 glasses ⇄ Even app (phone) ⇄ your Wi-Fi ⇄ your Mac: backend/ (Node, fastify)
                                                  ⇄ Telegram (GramJS, your own account)
                                                  ⇄ Claude API (rank, drafts, tidy)
                                                  ⇄ whisper.cpp (speech to text, local)
```

The web app (`app/`, Vite + TypeScript + Even Hub SDK) runs inside the Even app and draws the card on the glasses. The backend reads only opted-in chats, ranks the unread ones and writes three drafts for the top one.

## Build your own local-backend G2 app

GlanceReply is also a working pattern for any Even Hub app that needs a backend on your own computer (local models, files, private APIs). Copy what you need:

- **Whitelist your LAN origin.** The Even app only lets the web app reach origins in the `network` whitelist of `app.json`. Put `http://<lan-ip>:<port>` there in a gitignored `app.local.json` and pack that, so your IP never lands in git.
- **Why 127.0.0.1 fails on glasses.** In the simulator, app and backend share a computer. On G2 the app runs on your phone, where 127.0.0.1 is the phone itself. Use the Mac's LAN IP (`ipconfig getifaddr en0`).
- **A token per install.** Generate a random token at setup (`backend/scripts/setup-token.sh`), require it on every request and WebSocket, and never ship a build that contains it.
- **Keys in the keychain.** Read secrets through one command (`security find-generic-password`), so no file holds them.
- **Host check (421).** Answer only requests whose `Host` is localhost or an address you listed (`GLANCEREPLY_HOSTS`, bare IP). This blocks DNS-rebinding pages in a browser.
- **Origin check (CORS).** Allow only known origins (`GLANCEREPLY_ORIGINS`); answer `403 bad_origin` to the rest.

The code: [backend/src/api.ts](backend/src/api.ts) (host, origin and token checks), [setup.sh](setup.sh) (LAN address, private build), [app/src/api.ts](app/src/api.ts) (backend address).

## Troubleshooting

- **`421 bad_host`:** the backend does not know your LAN address. Run `./setup.sh` again, or set `GLANCEREPLY_HOSTS=<lan-ip>` (no port) in `backend/.env`.
- **`403 bad_origin` on glasses:** add the origin the Even app uses to `GLANCEREPLY_ORIGINS` in `backend/.env` (the backend logs it as `bad_origin`).
- **`AUTH_KEY_DUPLICATED`:** two backends used one Telegram login. Stop one, then `npm run login` again.
- **`FLOOD_WAIT`:** Telegram asks you to slow down. Wait the number of seconds it gives.
- **The glasses cannot reach the Mac:** same Wi-Fi on both? Is the macOS firewall allowing Node? Did your LAN IP change? (run `./setup.sh` again).

## Tests

`./test/setup.test.sh` · `cd backend && npm test && npm run typecheck` · `cd app && npm test && npm run build`. The test log is in [docs/test-run.md](docs/test-run.md).

## Credits and licence

Built for the Even Realities Heads Up Hackathon (November 2026) by Thatched. Uses the Even Hub SDK, GramJS, the Anthropic SDK and whisper.cpp. The Even Hub CLI is used through `npx` only and is not shipped here.

MIT (see [LICENSE](LICENSE)).
