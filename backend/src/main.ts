// Entry point (BUILD-SPEC §11): config → Telegram → Claude → queue → API on 127.0.0.1:18787.
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp, type App } from './api.js';
import { anthropicLlm, Brain } from './claude.js';
import { loadConfig } from './config.js';
import { log, logError } from './log.js';
import { getSecret } from './secrets.js';
import { SendQueue } from './sendQueue.js';
import { GramTelegram } from './telegram.js';

/** Fails early with a clear message instead of a half-started backend. */
function assertPortFree(port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', (err: NodeJS.ErrnoException) =>
      reject(new Error(err.code === 'EADDRINUSE' ? `port ${port} busy: another backend is running` : err.message)),
    );
    s.listen(port, host, () => s.close(() => resolve()));
  });
}

async function main(): Promise<void> {
  try {
    process.loadEnvFile(resolve(dirname(fileURLToPath(import.meta.url)), '..', '.env'));
  } catch {
    /* no .env: the token check below explains */
  }
  const token = process.env.GLR_TOKEN;
  if (!token) throw new Error('GLR_TOKEN missing: run scripts/setup-token.sh');
  const cfg = loadConfig();
  await assertPortFree(cfg.port, cfg.host);
  const tg = await GramTelegram.connect();
  const key = await getSecret('glancereply-api', 'glancereply');
  if (!key) log('llm_unavailable', { reason: 'no_key' });
  const brain = new Brain(key ? anthropicLlm(key) : null, () => cfg.optInChats);
  let api: App | null = null;
  const queue = new SendQueue(tg, {
    cancelWindowMs: cfg.cancelWindowMs,
    takebackWindowMs: cfg.takebackWindowMs,
    onChange: (s) => api?.broadcastSend(s),
  });
  api = await buildApp({ cfg, queue, inbox: tg, brain, token });
  await api.app.listen({ port: cfg.port, host: cfg.host });
  log('ready', { port: cfg.port, host: cfg.host, optIn: cfg.optInChats.length, llm: brain.available });

  let stopping = false;
  const stop = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    log('stopping', { signal });
    await api?.app.close().catch(() => undefined);
    await tg.close().catch(() => undefined);
    process.exit(0);
  };
  process.once('SIGINT', () => void stop('SIGINT'));
  process.once('SIGTERM', () => void stop('SIGTERM'));
}

main().catch((err: unknown) => {
  logError('fatal', err);
  process.exit(1);
});
