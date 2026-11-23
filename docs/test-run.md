# Test run (TEST PLAN T1-T18)

Date of all results: 2026-11-23. Only results backed by a saved run are marked PASS; everything else is NOT RUN YET.
No secrets, chat ids, real names or message text are recorded here. Commands run from the repo root.

| T | What it checks | Result | How to rerun |
|---|---|---|---|
| T1 | Team page: solo entry, max 2 tracks | PASS: 1 member; 2 tracks (Messaging & News, AI Assistants & Work) on the DoraHacks page | open the team page, compare to the rule |
| T2 | Repo public; clean clone follows README and reaches a card in the simulator | PARTIAL: clean clone PASS (44 s clone to card; npm cache warm, login step skipped, model symlinked). Public check PASS (visibility PUBLIC) | `gh repo view Tharun2075/glancereply --json visibility`; `git clone -b integrate <repo>` then follow README |
| T3 | First commit at or after 2026-11-23T08:00Z; README has "What existed before Nov 23" | PASS: first commit 2026-11-23T09:00:21Z; README block present and identical to the spec text | `git log --reverse --format=%cI \| head -1` |
| T4 | No secrets in history or built bundle | PASS: gitleaks 0 leaks, 18 commits, all refs | `gitleaks detect` |
| T5 | Only listed external services | NOT RUN YET | grep backend deps and network calls against `app.json` whitelist |
| T6 | Real data, no mocks: fresh bot message becomes a card | PASS: card from a live test-bot message in 3.79 s. Fixture grep of the prod path NOT RUN YET | Send yourself a message in an opted-in chat, then `curl -H "x-glr-token: $T" 127.0.0.1:18787/card` |
| T7 | Card visible to reply delivered, 5 trials | PASS: 5.31, 5.42, 5.31, 5.30, 5.30 s (includes the 5 s cancel window; limit 8.5 s) | `APP_URL=http://127.0.0.1:<port>/ bash spike/run-spike.sh` plus the trial driver (see docs/HOW-TO-TEST.md) |
| T8 | Send-cancel and take-back (compare-and-set) | PARTIAL: live run PASS for cancel never sent, send after window, double take-back deletes once (1 delete), edited message refused and kept. Cases d, e, f, h (outside reply, two fields, two-hop, already gone) NOT RUN YET live | `cd backend && bash test/live.sh`; `npx vitest run` |
| T9 | Ranking sanity on 20 labelled messages | PASS: 20/20 (need 17) | `cd backend && npx tsx eval/run.ts all` |
| T10 | Drafts invent no facts or commitments | PASS: 0 invented facts in 20 cases, read by hand; 8 soft word flags all false positives; human spot-check of 5 NOT RUN YET as a separate step | `cd backend && npx tsx eval/run.ts all` |
| T11 | Voice path: WER, noisy clip gives "didn't catch that" | PASS: WER 5.2% (3/58 words, 10 phrases, limit 15%); noise clip shows "Didn't catch that - hold to retry" (first failed, fixed) | `bash spike/wer.sh`; `cd backend && npx tsx eval/noise.ts` |
| T12 | Display: every screen at 576x288, max 4 lines, no mid-word truncation | NOT RUN YET (screenshots of card, sending, sent, taken back exist; no checklist pass) | screenshots from the simulator, then the design checklist |
| T13 | No message bodies stored; only opted-in chats reach Claude | NOT RUN YET (code read only; no 1 h disk grep) | run 1 h, grep the data dir for bodies; check the Anthropic request log |
| T14 | All origins whitelisted, no CORS errors | PASS: 0 CORS errors in the simulator console over the 5-trial run | same run as T7, read the console log |
| T15 | Video at most 3:00, simulator and real delivery shown | PASS: 2:01 (121.4 s); simulator card and the reply arriving in Telegram both shown | `ffprobe -v error -show_entries format=duration video.mp4` |
| T16 | Submission complete, visible logged out | PASS: dorahacks.io/build/51709 opens logged out with video, repo link and description | open the entry logged out |
| T17 | No STAY-AWAY phrases; all MUST terms present | PASS: 0 STAY-AWAY hits; 576 x 288, monochrome green, NIST AI RMF, EU AI Act, GDPR, FTC Act Section 5 each present | grep README for each phrase |
| T18 | Submitted before 2026-11-29T19:59Z | PASS: submitted 2026-11-23T14:18Z | read the submitted timestamp on the page |

Other checks on 2026-11-23: backend 50 tests and app 43 tests green, tsc clean, vite build OK; `npm audit --omit=dev` 0 vulnerabilities in both packages.
