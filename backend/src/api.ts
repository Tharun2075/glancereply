// HTTP + WebSocket API. Fastify logger off; our allowlist logger only.
import { createHash, timingSafeEqual } from 'node:crypto';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { LlmUnavailable, MODELS, NotOptedIn, type Brain } from './claude.js';
import { log, logError } from './log.js';
import type { SendQueue } from './sendQueue.js';
import { transcribe as whisper } from './stt.js';
import type { Card, Config, Draft, SendPublic, TgInbox } from './types.js';

export interface AppDeps {
  cfg: Config;
  queue: SendQueue;
  inbox: TgInbox;
  brain: Brain;
  /** Per-install shared secret (GLR_TOKEN); every route and both WebSockets require it. */
  token: string;
  now?: () => number;
  transcribe?: (pcm: Buffer) => Promise<string>;
}

export interface App {
  app: FastifyInstance;
  /** Push a send state to every /ws client (wire this as SendQueue onChange). */
  broadcastSend: (state: SendPublic) => void;
}

/** 60 s of 16 kHz s16le mono; a longer utterance closes the socket. */
export const MAX_UTTERANCE_BYTES = 60 * 32000;
/** Host header allowlist (DNS-rebinding guard); extra hosts via GLANCEREPLY_HOSTS (comma list). */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', ...(process.env.GLANCEREPLY_HOSTS ?? '').split(',').filter(Boolean)]);

/** Browser Origin allowlist: localhost / 127.0.0.1 on any port, plus GLANCEREPLY_ORIGINS (exact, comma list). */
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
export function originAllowed(origin: string, extra: string[] = (process.env.GLANCEREPLY_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean)): boolean {
  return LOCAL_ORIGIN.test(origin) || extra.includes(origin);
}

/** Constant-time, length-safe token comparison. */
export function tokenOk(given: unknown, want: string): boolean {
  if (typeof given !== 'string' || !want) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(want).digest();
  return timingSafeEqual(a, b);
}

const NO_KEY_HINT = 'No Claude key: store it with secret-put glancereply-api glancereply, then restart';

function str(v: unknown): string | null {
  if (typeof v === 'number') return String(v);
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

export async function buildApp(deps: AppDeps): Promise<App> {
  const { cfg, queue, inbox, brain } = deps;
  const now = deps.now ?? Date.now;
  const transcribe = deps.transcribe ?? whisper;
  const optIn = new Set(cfg.optInChats);
  const muted = new Map<string, number>();
  const drafts = new Map<string, { gist: string; drafts: Draft[] }>();
  const clients = new Set<WebSocket>();

  const app = Fastify({ logger: false });
  await app.register(cors, {
    origin: (origin, cb) => cb(null, origin === undefined || originAllowed(origin)),
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['content-type', 'x-glr-token'],
  });
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });
  app.addHook('onRequest', async (req, reply) => {
    const host = (req.headers.host ?? '').replace(/:\d+$/, '');
    if (!LOCAL_HOSTS.has(host)) return reply.code(421).send({ error: 'bad_host' });
    if (req.method === 'OPTIONS') return; // CORS preflight carries no custom headers; @fastify/cors answers it
    const origin = req.headers.origin;
    if (origin !== undefined && !originAllowed(origin)) {
      log('bad_origin', { origin: origin.slice(0, 100) }); // names the origin to add to GLANCEREPLY_ORIGINS
      return reply.code(403).send({ error: 'bad_origin' });
    }
    let given: unknown = req.headers['x-glr-token'];
    if (given === undefined && String(req.headers.upgrade ?? '').toLowerCase() === 'websocket') {
      given = new URL(req.url, 'http://x').searchParams.get('token') ?? undefined;
    }
    if (!tokenOk(given, deps.token)) return reply.code(401).send({ error: 'unauthorized' });
  });

  const push = (msg: object): void => {
    const data = JSON.stringify(msg);
    for (const ws of clients) if (ws.readyState === 1) ws.send(data);
  };
  const broadcastSend = (state: SendPublic): void => push({ type: 'send', ...state });
  inbox.onIncoming((chatId) => {
    if (optIn.has(chatId)) push({ type: 'inbox', chatId });
  });

  const active = (): string[] =>
    cfg.optInChats.filter((id) => {
      const until = muted.get(id);
      if (until === undefined) return true;
      if (until <= now()) {
        muted.delete(id);
        return true;
      }
      return false;
    });

  app.get('/health', async () => ({ ok: true }));

  app.get('/card', async (_req, reply) => {
    if (!brain.available) return reply.code(503).send({ error: 'llm_unavailable', hint: NO_KEY_HINT });
    const chats = await inbox.unreadChats(active());
    const usable = chats.filter((c) => c.messages.length > 0);
    if (!usable.length) return { empty: true };
    try {
      const ranked = await brain.rank(usable);
      if (!ranked.length) return { empty: true };
      const top = ranked[0];
      const chat = usable[top.index];
      const last = chat.messages[chat.messages.length - 1];
      const key = `${chat.chatId}:${last.msgId}`;
      let d = drafts.get(key);
      if (!d) {
        d = await brain.draft(chat);
        for (const k of drafts.keys()) if (k.startsWith(`${chat.chatId}:`)) drafts.delete(k);
        drafts.set(key, d);
      }
      const card: Card = {
        chatId: chat.chatId,
        msgId: last.msgId,
        sender: chat.sender,
        gist: d.gist,
        reasons: top.reasons,
        drafts: d.drafts,
      };
      log('card_served', { chatId: chat.chatId, msgId: last.msgId });
      return card;
    } catch (err) {
      if (err instanceof LlmUnavailable) return reply.code(503).send({ error: 'llm_unavailable', hint: NO_KEY_HINT });
      throw err;
    }
  });

  app.post('/send', async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const chatId = str(body.chatId);
    const text = str(body.text);
    if (!chatId || !text) return reply.code(400).send({ error: 'missing_field', need: ['chatId', 'text'] });
    if (!optIn.has(chatId)) return reply.code(403).send({ error: 'not_opted_in' });
    return queue.send(chatId, text);
  });

  app.post('/cancel', async (req, reply) => {
    const sendId = str(((req.body ?? {}) as Record<string, unknown>).sendId);
    if (!sendId) return reply.code(400).send({ error: 'missing_field', need: ['sendId'] });
    return queue.cancel(sendId);
  });

  app.post('/takeback', async (req, reply) => {
    const sendId = str(((req.body ?? {}) as Record<string, unknown>).sendId);
    if (!sendId) return reply.code(400).send({ error: 'missing_field', need: ['sendId'] });
    try {
      return await queue.takeback(sendId);
    } catch (err) {
      const name = err instanceof Error ? err.name : 'Error';
      logError('takeback_failed', err, { sendId });
      return reply.code(502).send({ ok: false, error: 'telegram_error', retry: true, name });
    }
  });

  app.get('/send/:sendId', async (req, reply) => {
    const s = queue.get((req.params as { sendId: string }).sendId);
    return s ?? reply.code(404).send({ error: 'unknown_send' });
  });

  app.post('/mute', async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const chatId = str(body.chatId);
    if (!chatId) return reply.code(400).send({ error: 'missing_field', need: ['chatId'] });
    if (!optIn.has(chatId)) return reply.code(403).send({ error: 'not_opted_in' });
    const minutes = Number(body.minutes ?? 60);
    if (!Number.isFinite(minutes) || minutes <= 0) return reply.code(400).send({ error: 'bad_minutes' });
    const mutedUntil = now() + minutes * 60000;
    muted.set(chatId, mutedUntil);
    log('chat_muted', { chatId, minutes });
    return { ok: true, chatId, mutedUntil };
  });

  app.post('/tidy', async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const chatId = str(body.chatId);
    const text = str(body.text);
    if (!chatId || !text) return reply.code(400).send({ error: 'missing_field', need: ['chatId', 'text'] });
    if (!brain.available) return reply.code(503).send({ error: 'llm_unavailable', hint: NO_KEY_HINT });
    try {
      return await brain.tidy(chatId, text);
    } catch (err) {
      if (err instanceof NotOptedIn) return reply.code(403).send({ error: 'not_opted_in' });
      if (err instanceof LlmUnavailable) return reply.code(503).send({ error: 'llm_unavailable', hint: NO_KEY_HINT });
      throw err;
    }
  });

  app.get('/privacy', async () => ({
    optInChats: cfg.optInChats,
    onlyOptInTextLeavesDevice: true,
    sentToClaude: 'Text of unread messages from opt-in chats only, plus your dictated reply when you tidy it',
    models: MODELS,
    storesMessageBodies: false,
    logs: 'Event names, ids and timings only; never message text',
    draftsLabel: 'AI draft',
    takebackWindowSec: cfg.takebackWindowMs / 1000,
    cancelWindowSec: cfg.cancelWindowMs / 1000,
  }));

  app.get('/ws', { websocket: true }, (socket) => {
    clients.add(socket);
    socket.on('close', () => clients.delete(socket));
  });

  app.get('/stt', { websocket: true }, (socket) => {
    let chunks: Buffer[] = [];
    let bytes = 0;
    socket.on('message', (data: Buffer, isBinary: boolean) => {
      if (isBinary) {
        bytes += data.length;
        if (bytes > MAX_UTTERANCE_BYTES) {
          log('stt_too_long', { bytes });
          socket.send(JSON.stringify({ type: 'error', bytes, error: 'audio_too_long' }));
          socket.close(1009);
          chunks = [];
          return;
        }
        chunks.push(Buffer.from(data));
        return;
      }
      if (data.toString() !== 'end') return;
      const pcm = Buffer.concat(chunks);
      const n = bytes;
      chunks = [];
      bytes = 0;
      const t0 = now();
      transcribe(pcm).then(
        (text) => {
          log('stt_final', { bytes: n, ms: now() - t0 });
          socket.send(JSON.stringify({ type: 'final', bytes: n, text }));
        },
        (err: unknown) => {
          logError('stt_failed', err, { bytes: n });
          socket.send(JSON.stringify({ type: 'error', bytes: n, error: 'stt_failed' }));
        },
      );
    });
  });

  return { app, broadcastSend };
}
