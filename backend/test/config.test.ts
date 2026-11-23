import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

const example = new URL('../config.example.json', import.meta.url).pathname;

describe('config (sec L1)', () => {
  it('the tracked example opts in no chats and loads with the defaults', () => {
    expect(JSON.parse(readFileSync(example, 'utf8')).optInChats).toEqual([]);
    expect(loadConfig(example)).toMatchObject({ optInChats: [], port: 18787, host: '127.0.0.1' });
  });

  it('the real config.json is git-ignored and untracked', () => {
    const cwd = new URL('..', import.meta.url).pathname;
    expect(execFileSync('git', ['check-ignore', 'config.json'], { cwd, encoding: 'utf8' }).trim()).toBe('config.json');
    expect(execFileSync('git', ['ls-files', 'config.json'], { cwd, encoding: 'utf8' }).trim()).toBe('');
  });

  it('a missing config.json says how to fix it', () => {
    expect(() => loadConfig('/nonexistent/config.json')).toThrow(/Fix: cp backend\/config.example.json/);
  });
});
