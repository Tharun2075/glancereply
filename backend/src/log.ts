// Allowlist-only JSON logger (BUILD-SPEC §11).
// Any key that could carry message text makes it throw, by construction.
// pino + redact was rejected: redact is a denylist, a new field name would leak.

export const FORBIDDEN_KEY = /text|body|message|draft|gist|content|prompt/i;

type Safe = string | number | boolean | null | undefined | Safe[];
export type LogFields = Record<string, Safe>;

let sink: (line: string) => void = (line) => process.stdout.write(line + '\n');

export function setLogSink(fn: (line: string) => void): void {
  sink = fn;
}

export function log(event: string, fields: LogFields = {}): void {
  for (const k of Object.keys(fields)) {
    if (FORBIDDEN_KEY.test(k)) throw new Error(`log: forbidden field "${k}"`);
    const v = fields[k];
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) throw new Error(`log: nested field "${k}"`);
  }
  if (process.env.GLANCEREPLY_QUIET === '1') return;
  sink(JSON.stringify({ t: new Date().toISOString(), event, ...fields }));
}

/** Fatal/error logging: name only in production; name + first 120 chars otherwise. */
export function logError(event: string, err: unknown, fields: LogFields = {}): void {
  const e = err as { name?: string; message?: string; errorMessage?: string };
  const name = e?.errorMessage ?? e?.name ?? 'Error';
  // Library messages can carry paths or peer text; keep them out of production logs.
  const detail = process.env.NODE_ENV === 'production' ? undefined : String(e?.message ?? err).slice(0, 120);
  log(event, detail === undefined ? { ...fields, error: name } : { ...fields, error: name, detail });
}
