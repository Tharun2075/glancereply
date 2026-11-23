import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { buildApp } from '../src/api.js';
import { Brain } from '../src/claude.js';
import { SendQueue } from '../src/sendQueue.js';
import type { Config } from '../src/types.js';
import { FakeTelegram } from './fakeTelegram.js';
import { fakeLlm } from './fakeLlm.js';

const cfg: Config = { optInChats: ['1', '2'], port: 0, host: '127.0.0.1', cancelWindowMs: 40, takebackWindowMs: 5000 };
const DRAFT = '{"gist":"Lunch tomorrow?","drafts":[{"text":"Yes, see you"},{"text":"Can we do Friday?"},{"text":"Sorry, busy"}]}';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Asks the OS for a free port (never the backend's 18787). */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => resolve(port));
    });
  });
}

const open: { close: () => Promise<unknown> }[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close();
});

async function setup(answers: string[] | null, extra: Partial<Parameters<typeof buildApp>[0]> = {}) {
  const tg = new FakeTelegram();
  const f = answers ? fakeLlm(answers) : null;
  const brain = new Brain(f?.llm ?? null, () => cfg.optInChats);
  let app: Awaited<ReturnType<typeof buildApp>>;
  const queue = new SendQueue(tg, { ...cfg, onChange: (s) => app.broadcastSend(s) });
  app = await buildApp({ cfg, queue, inbox: tg, brain, ...extra });
  open.push(app.app);
  return { tg, f, queue, app: app.app };
}

describe('api (§5)', () => {
  it('1 /card: empty, then the top opted-in chat with 3 drafts; CORS header; cached per last message', async () => {
    const { tg, f, app } = await setup([DRAFT, DRAFT]);
    let r = await app.inject({ method: 'GET', url: '/card', headers: { origin: 'http://x' } });
    expect(r.statusCode).toBe(200);
    expect(r.headers['access-control-allow-origin']).toBe('*');
    expect(r.json()).toEqual({ empty: true });
    tg.setSender('1', 'Anna');
    const id = tg.incoming('1', 'Lunch tomorrow?');
    tg.incoming('99', 'not opted in');
    r = await app.inject({ method: 'GET', url: '/card' });
    const card = r.json();
    expect(card).toMatchObject({ chatId: '1', msgId: id, sender: 'Anna', gist: 'Lunch tomorrow' });
    expect(card.drafts).toHaveLength(3);
    expect(card.drafts[0]).toMatchObject({ text: 'Yes, see you', aiGenerated: true });
    await app.inject({ method: 'GET', url: '/card' });
    expect(f!.calls).toHaveLength(1); // single chat: no rank call; draft cached
    expect(f!.calls.every((c) => !c.user.includes('not opted in'))).toBe(true);
    const pre = await app.inject({ method: 'OPTIONS', url: '/send', headers: { origin: 'http://x', 'access-control-request-method': 'POST' } });
    expect(pre.statusCode).toBe(204);
  });

  it('2 no Claude key: /card and /tidy answer 503 llm_unavailable, never a fake draft', async () => {
    const { tg, app } = await setup(null);
    tg.incoming('1', 'hi');
    const c = await app.inject({ method: 'GET', url: '/card' });
    expect(c.statusCode).toBe(503);
    expect(c.json()).toMatchObject({ error: 'llm_unavailable' });
    expect(c.json().hint).toBeTruthy();
    const t = await app.inject({ method: 'POST', url: '/tidy', payload: { chatId: '1', text: 'ok' } });
    expect(t.statusCode).toBe(503);
  });

  it('3 /mute hides the chat from /card; not opted in is 403', async () => {
    const { tg, app } = await setup([DRAFT]);
    tg.incoming('1', 'hi');
    const m = await app.inject({ method: 'POST', url: '/mute', payload: { chatId: '1' } });
    expect(m.json()).toMatchObject({ ok: true, chatId: '1' });
    expect(m.json().mutedUntil).toBeGreaterThan(Date.now() + 59 * 60000);
    expect((await app.inject({ method: 'GET', url: '/card' })).json()).toEqual({ empty: true });
    expect((await app.inject({ method: 'POST', url: '/mute', payload: { chatId: '99' } })).statusCode).toBe(403);
  });

  it('4 /send, /cancel, /takeback, /send/:id; 400 and 403 refusals; 502 on Telegram error', async () => {
    const { tg, app } = await setup(null);
    expect((await app.inject({ method: 'POST', url: '/send', payload: { chatId: '1' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/send', payload: { chatId: '99', text: 'x' } })).statusCode).toBe(403);
    expect(tg.calls.send).toBe(0);
    const a = (await app.inject({ method: 'POST', url: '/send', payload: { chatId: '1', text: 'first' } })).json();
    expect(a).toMatchObject({ chatId: '1', state: 'queued' });
    expect(a.text).toBeUndefined();
    expect((await app.inject({ method: 'POST', url: '/cancel', payload: { sendId: a.sendId } })).json()).toMatchObject({ ok: true });
    const b = (await app.inject({ method: 'POST', url: '/send', payload: { chatId: '1', text: 'second' } })).json();
    await sleep(80);
    const s = (await app.inject({ method: 'GET', url: `/send/${b.sendId}` })).json();
    expect(s.state).toBe('sent');
    expect(tg.sentTexts.map((s) => s.text)).toEqual(['second']);
    const tb = await app.inject({ method: 'POST', url: '/takeback', payload: { sendId: b.sendId } });
    expect(tb.json()).toMatchObject({ ok: true });
    expect(tg.exists('1', s.msgId)).toBe(false);
    expect((await app.inject({ method: 'GET', url: '/send/nope' })).statusCode).toBe(404);
    const c = (await app.inject({ method: 'POST', url: '/send', payload: { chatId: '2', text: 'third' } })).json();
    await sleep(80);
    tg.failNextRead = true;
    const bad = await app.inject({ method: 'POST', url: '/takeback', payload: { sendId: c.sendId } });
    expect(bad.statusCode).toBe(502);
    expect(bad.json()).toMatchObject({ ok: false, error: 'telegram_error', retry: true });
  });

  it('5 /privacy lists every promise field', async () => {
    const { app } = await setup(null);
    const p = (await app.inject({ method: 'GET', url: '/privacy' })).json();
    expect(p).toMatchObject({
      optInChats: ['1', '2'],
      onlyOptInTextLeavesDevice: true,
      storesMessageBodies: false,
      draftsLabel: 'AI draft',
      takebackWindowSec: 5,
      cancelWindowSec: 0.04,
    });
    for (const k of ['sentToClaude', 'models', 'logs']) expect(p[k]).toBeTruthy();
    const evil = await app.inject({ method: 'GET', url: '/privacy', headers: { host: 'evil.example:18787' } });
    expect(evil.statusCode).toBe(421); // DNS-rebinding guard
  });

  it('6 WS /stt: real whisper-cli turns invoice.pcm into text; /ws gets inbox pushes', async () => {
    const { tg, app } = await setup(null);
    const port = await freePort();
    await app.listen({ port, host: '127.0.0.1' });
    const feed = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const pushes: unknown[] = [];
    feed.on('message', (d) => pushes.push(JSON.parse(String(d))));
    await new Promise((r) => feed.once('open', r));
    tg.incoming('1', 'x');
    tg.incoming('99', 'y');
    const pcm = readFileSync(new URL('./fixtures/invoice.pcm', import.meta.url));
    const ws = new WebSocket(`ws://127.0.0.1:${port}/stt`);
    await new Promise((r) => ws.once('open', r));
    for (let i = 0; i < pcm.length; i += 3200) ws.send(pcm.subarray(i, i + 3200));
    ws.send('end');
    const msg = JSON.parse(String(await new Promise((r) => ws.once('message', r))));
    expect(msg).toMatchObject({ type: 'final', bytes: pcm.length });
    expect(msg.text.toLowerCase()).toContain('invoice');
    ws.send('end'); // buffers reset per utterance: empty audio is an error, not the old text
    const again = JSON.parse(String(await new Promise((r) => ws.once('message', r))));
    expect(again).toMatchObject({ type: 'error', bytes: 0 });
    expect(pushes).toEqual([{ type: 'inbox', chatId: '1' }]);
    ws.close();
    feed.close();
  }, 60000);
});
