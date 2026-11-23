// T11 noise: post spike/fixtures/noise.wav to the real /stt route (real whisper-cli), then render the transcript screen
// exactly as app/src/main.ts stopDictation() does (raw = ok ? text.trim() : '').
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { buildApp } from '../src/api.js';
import { Brain } from '../src/claude.js';
import { SendQueue } from '../src/sendQueue.js';
import { FakeTelegram } from '../test/fakeTelegram.js';
import { render } from '../../app/src/screens';

const here = dirname(fileURLToPath(import.meta.url));
const env = readFileSync(join(here, '..', '.env'), 'utf8');
const token = /^GLR_TOKEN=(.+)$/m.exec(env)?.[1];
if (!token) throw new Error('GLR_TOKEN missing: run scripts/setup-token.sh');
const wav = readFileSync(join(here, '..', '..', 'spike', 'fixtures', 'noise.wav'));
const pcm = wav.subarray(44);

const port: number = await new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); }); });
const cfg = { optInChats: [], port, host: '127.0.0.1', cancelWindowMs: 40, takebackWindowMs: 5000 };
const tg = new FakeTelegram();
const queue = new SendQueue(tg, cfg);
const { app } = await buildApp({ cfg, queue, inbox: tg, brain: new Brain(null, () => []), token });
await app.listen({ port, host: '127.0.0.1' });
const msg: { type: string; text?: string; error?: string } = await new Promise((res, rej) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/stt`, { headers: { 'x-glr-token': token } });
  ws.on('open', () => { for (let i = 0; i < pcm.length; i += 3200) ws.send(pcm.subarray(i, i + 3200)); ws.send('end'); });
  ws.on('message', (d) => { res(JSON.parse(String(d))); ws.close(); });
  ws.on('error', rej);
  setTimeout(() => rej(new Error('timeout')), 30000);
});
await app.close();
console.log('STT reply:', JSON.stringify(msg));
const raw = msg.type === 'final' ? (msg.text ?? '').trim() : '';
const lines = render({ kind: 'transcript', raw, tidy: null, showTidy: false } as never);
console.log('SCREEN:', JSON.stringify(lines));
const ok = lines[0] === "Didn't catch that - hold to retry";
console.log(ok ? 'T11 noise: PASS' : 'T11 noise: FAIL');
process.exit(ok ? 0 : 1);
