import { describe, expect, it } from 'vitest';
import { log, logError, setLogSink } from '../src/log.js';

describe('allowlist logger (§11)', () => {
  it('throws on text-like keys, writes safe JSON lines', () => {
    const lines: string[] = [];
    setLogSink((l) => lines.push(l));
    const prev = process.env.GLANCEREPLY_QUIET;
    delete process.env.GLANCEREPLY_QUIET;
    for (const k of ['text', 'Body', 'message', 'draftText', 'gist', 'content', 'systemPrompt']) {
      expect(() => log('x', { [k]: 'leak' })).toThrow(/forbidden/);
    }
    log('send_sent', { sendId: 'a', ms: 3 });
    process.env.GLANCEREPLY_QUIET = prev;
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ event: 'send_sent', sendId: 'a', ms: 3 });
  });

  it('logError: no raw error text in production (sec L2)', () => {
    const lines: string[] = [];
    setLogSink((l) => lines.push(l));
    const prev = { q: process.env.GLANCEREPLY_QUIET, env: process.env.NODE_ENV };
    delete process.env.GLANCEREPLY_QUIET;
    const err = new Error('ENOENT /Users/someone/private/peer text');
    process.env.NODE_ENV = 'production';
    logError('stt_failed', err, { bytes: 4 });
    process.env.NODE_ENV = 'test';
    logError('stt_failed', err, { bytes: 4 });
    process.env.GLANCEREPLY_QUIET = prev.q;
    process.env.NODE_ENV = prev.env;
    const [prod, dev] = lines.map((l) => JSON.parse(l));
    expect(prod).toMatchObject({ event: 'stt_failed', error: 'Error', bytes: 4 });
    expect(prod.detail).toBeUndefined();
    expect(lines[0]).not.toContain('private');
    expect(dev.detail).toContain('ENOENT');
  });
});
