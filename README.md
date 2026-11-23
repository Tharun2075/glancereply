# GlanceReply

Telegram triage for Even Realities G2 glasses. GlanceReply shows one card: the one chat that needs you now, with three short AI drafts or a reply you dictate. Tap to send. You get 5 s to cancel, and 60 s to take the message back after it is sent.

Built for the Heads Up Hackathon (Even Realities × TVM Ventures × Daos Hub), tracks 01 Messaging & News and 04 AI Assistants & Work.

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
- Line 4: which draft (1/3), "check facts" when the draft needs a read before sending (see Privacy & safety), and the hints. The ring moves through the drafts, then "Mute 1h", then refresh.
- After a tap: "Sending in 5 s" (double-tap cancels), then "Sent to <name>" (double-tap takes it back for 60 s).

## How it works

```
G2 glasses ⇄ Even app (phone / simulator) ⇄ app/ (web app, Even Hub SDK)
                                              ⇅ HTTP + WebSocket, 127.0.0.1:18787, per-install token
                                           backend/ (Node) ⇄ Telegram (GramJS, your own account)
                                                           ⇄ Claude API (rank, drafts, tidy)
                                                           ⇄ whisper.cpp (speech to text, on this computer)
```

The backend reads only the chats you opt in to, ranks the unread ones, and writes three drafts for the top one. Dictation is turned into text on your computer by whisper.cpp; no audio leaves the machine.

## Setup from a clean clone (macOS)

You need: macOS, Node.js 22.12 or newer (tested on Node 26), Homebrew, a Telegram account, and a Claude API key.

1. **Install packages**
   ```
   git clone https://github.com/Tharun2075/glancereply && cd glancereply
   (cd backend && npm ci) && (cd app && npm ci)
   ```
2. **Speech to text**: whisper.cpp and its English base model (about 150 MB, MIT licence).
   ```
   brew install whisper-cpp            # gives whisper-cli
   mkdir -p backend/models
   curl -L -o backend/models/ggml-base.en.bin \
     https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin
   ```
3. **Secrets go in the macOS keychain, never in files.** Each command asks for the value at a hidden prompt.
   - Telegram API id and hash: create an app at https://my.telegram.org (API development tools), then store `apiId:apiHash`:
     `backend/scripts/secret-put.sh telegram-api owner`
   - Claude API key (https://console.anthropic.com):
     `backend/scripts/secret-put.sh glancereply-api glancereply`
4. **First Telegram login (once).** It asks for your phone number, the login code Telegram sends you, and your 2FA password if you have one, then stores the session in the keychain as `telegram-gramjs owner`:
   `cd backend && npm run login && cd ..`
5. **Per-install token.** It creates `backend/.env` and `app/.env.local` with a random token that the app must send on every request:
   `backend/scripts/setup-token.sh`  (prints `token ready`)
6. **Pick the chats GlanceReply may read.**
   `cp backend/config.example.json backend/config.json`, then put the chat ids in `optInChats`, for example `["me", "123456789"]`. `"me"` is Saved Messages; a user or bot id is a plain number; a group id starts with `-100`. Chats not on this list are never read.
7. **Run the backend** (keep it running; only one process per Telegram session):
   `cd backend && npm start`  → logs `ready` on 127.0.0.1:18787.
8. **Run the app in the Even Hub simulator** (second terminal):
   ```
   cd app && npx vite --port 5173
   npx @evenrealities/evenhub-simulator@0.9.5 http://127.0.0.1:5173
   ```
   The simulator shows the card for the chat that needs you most. Send yourself a message in an opted-in chat if it is empty.

Optional settings in `backend/.env` (see `backend/.env.example`): `PORT`, `GLANCEREPLY_CONFIG`, `GLANCEREPLY_QUIET`, `WHISPER_CLI`, `WHISPER_MODEL`, `GLANCEREPLY_HOSTS`, `GLANCEREPLY_ORIGINS`, and `SECRET_GET` (any command that prints a secret for `<service> <account>`; the default reads the macOS keychain).

**Real glasses.** The app calls `127.0.0.1:18787`, which only works when app and backend run on the same computer (the simulator). On G2 glasses the app runs inside the Even app on your phone, so it needs your computer's LAN address: change `BACKEND` in `app/src/api.ts` and the `network` whitelist in `app/app.json` to `http://<lan-ip>:18787`, start the backend with `GLANCEREPLY_HOSTS=<lan-ip>:18787` (and the app origin in `GLANCEREPLY_ORIGINS`), and set `host` in `backend/config.json` to the LAN address. Without this the backend answers `421 bad_host`. Use a trusted home network only.

**Tests**: `cd backend && npm test && npm run typecheck`; `cd app && npm test && npm run build`. The test log is in [docs/test-run.md](docs/test-run.md).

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

## Privacy & safety

- **Opt-in only.** The backend reads message text only from chats listed in `optInChats`. Text of unread messages from those chats is sent to the Claude API to rank chats and write drafts; your dictated text is sent only when you tidy it. Nothing else leaves your computer.
- **No storage of message text.** Message bodies are kept in memory only. Logs hold event names, ids and timings, never message text; in production (`NODE_ENV=production`) error details are left out too.
- **Voice stays local.** Speech is turned into text on your computer by whisper.cpp; the recording is a temporary file removed right after.
- **You always send.** Nothing goes out without your tap, every draft is labelled "AI draft", and the 5 s cancel and 60 s take-back windows are there for mistakes.
- **What "check facts" means.** A rule-based check (no AI) compares each draft with the chat. If the draft has a name, number, time or day that is not in the chat, the card shows "check facts" on it: read it before you send. A dictated reply that gains such a detail when tidied keeps your raw words. The check can miss things and can flag harmless drafts; it is a prompt to read, not a guarantee.
- **Privacy screen.** Ring up at the top of the card shows which chats are opted in, what goes to Claude, and which models are used.
- **Your token and your network.** `GLR_TOKEN` is built into the app bundle (`app/dist`) at build time, so anyone who has your build has your token: never publish your own `app/dist`, and run `setup-token.sh` again (then rebuild) if it leaks. Adding hosts to `GLANCEREPLY_HOSTS` or origins to `GLANCEREPLY_ORIGINS` opens the backend to those addresses; add only addresses on a network you trust.
- **How we thought about risk.** We used the NIST AI RMF (map, measure, manage) as a checklist: the main risks are a wrong draft going out and private text leaving the device, which is why there are human approval, the "check facts" flag, opt-in chats and the cancel/take-back windows. We kept the EU AI Act transparency idea in mind by labelling AI drafts on the card. For GDPR-style data minimisation, only opted-in text is processed and none is stored. In line with the FTC Act Section 5 rule against deceptive claims, this README does not promise that drafts are always right: they are suggestions you review. This is a hackathon project, not a certified or audited product.

## What existed before Nov 23
- Libraries: Even Hub SDK, GramJS (Telegram), Anthropic SDK, whisper.cpp.
- APIs: Telegram API, Claude API.
- Test bots: @glancereply_niteesh_bot, @glancereply_anna_bot (demo messages).

## Licence
MIT (see [LICENSE](LICENSE)).
