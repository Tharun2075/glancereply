# GlanceReply backend

Local Node 20+ service between the Even G2 app and Telegram. TypeScript strict, fastify, vitest.

## Run order
1. `npm ci` (Node 20+). `whisper-cli` on PATH (or `WHISPER_CLI`), model `models/ggml-base.en.bin` (or `WHISPER_MODEL`).
2. Secrets stored once with `secret-put`: `telegram-api owner` (`apiId:apiHash`), `telegram-gramjs owner` (StringSession),
   `glancereply-api glancereply` (Anthropic key; without it /card answers 503 and the rest still runs).
3. `cp config.example.json config.json`, then put the opt-in chat ids in `config.json` (`optInChats`; the file is git-ignored). Only these chats are read, ranked or sent to.
4. `npm test` (unit, no network) and `npm run typecheck`.
5. `npm run live` - Saved Messages + one Claude call. The backend must be stopped: one process per Telegram session
   (two give AUTH_KEY_DUPLICATED).
6. `npm start` - listens on 127.0.0.1:18787 and logs `ready`.
7. Real glasses reach the backend through the phone: set `GLANCEREPLY_HOSTS=<lan-ip>:18787,<tunnel-host>` or requests get 421.

## Env (names in .env.example)
`GLANCEREPLY_CONFIG` config path, `PORT` override, `GLANCEREPLY_HOSTS` extra allowed Host headers,
`GLANCEREPLY_QUIET` mute the log, `WHISPER_CLI` / `WHISPER_MODEL` speech-to-text, `SECRET_GET` secret tool path.

## API (BUILD-SPEC §5)
GET /card, POST /send, /cancel, /takeback, /mute, /tidy, GET /privacy, WS /ws (send + inbox events),
WS /stt (16 kHz mono s16le PCM frames, then "end"; answers `final` or `error`). The log is an allowlist: it never holds message text.

## GramJS calls used (https://gram.js.org/ , https://core.telegram.org/api)
- `new TelegramClient(new StringSession(..), apiId, apiHash)`, `connect`, `checkAuthorization`, `destroy`
- `getDialogs` (unread counts, entity cache), `getMessages` (by ids; by `minId` for replies after ours)
- `sendMessage`, `deleteMessages(.., { revoke: true })`, `addEventHandler(.., new NewMessage({ incoming: true }))`
- live test only: `editMessage` on Saved Messages

## Anthropic SDK calls used (https://docs.anthropic.com/en/api/messages)
- `new Anthropic({ apiKey, maxRetries: 1, timeout: 20000 })`, `client.messages.create({ model, max_tokens, system, messages })`
- rank + tidy: claude-haiku-5-5; draft: claude-sonnet-5-5.

## Speech to text
`whisper-cli -m <model> -f <wav> -nt -np -l en` (https://github.com/ggml-org/whisper.cpp), run in a temp dir removed afterwards.

## Home-made parts
- Send queue with compare-and-set take-back: BullMQ rejected (needs Redis, would persist text).
- Allowlist logger: pino redact rejected (a denylist; a new field would leak).
- Deterministic fact guard (`needsCheck`): trusting the model's own flag alone rejected.
- Draft cache (Map): lru-cache not needed for a handful of chats.
- Fake Telegram for tests: nock cannot fake MTProto.
- Port helpers: get-port unneeded for a few lines. WAV header: wavefile unneeded for 44 bytes.
