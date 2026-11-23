import { describe, expect, it } from 'vitest';
import { log, setLogSink } from '../src/log.js';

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
});
