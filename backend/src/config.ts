// Config loader (BUILD-SPEC §9). Secrets are never read here; see secrets.ts.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config } from './types.js';

const here = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_CONFIG_PATH = resolve(here, '..', 'config.json');

export const DEFAULTS: Config = {
  optInChats: [],
  port: 18787,
  host: '127.0.0.1',
  cancelWindowMs: 5000,
  takebackWindowMs: 60000,
};

export function loadConfig(path = process.env.GLANCEREPLY_CONFIG ?? DEFAULT_CONFIG_PATH): Config {
  if (!existsSync(path)) {
    throw new Error(`config: ${path} not found. Fix: cp backend/config.example.json backend/config.json, then put your opt-in chat ids in optInChats`);
  }
  const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<Config>;
  const cfg: Config = { ...DEFAULTS, ...raw };
  cfg.optInChats = (cfg.optInChats ?? []).map(String);
  if (process.env.PORT) cfg.port = Number(process.env.PORT);
  if (!Number.isInteger(cfg.port) || cfg.port <= 0) throw new Error('config: bad port');
  return cfg;
}
