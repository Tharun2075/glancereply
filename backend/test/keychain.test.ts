import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { storeSecret, storeSpec } from '../scripts/keychain.js';

describe('keychain store', () => {
  it('keeps the value out of argv and puts it on stdin', () => {
    const { args, stdin } = storeSpec('svc', 'acct', 'SECRET+/=value');
    expect(args).toEqual(['-i']);
    expect(args.join(' ')).not.toContain('SECRET');
    expect(stdin).toContain('SECRET+/=value');
  });
  it('rejects characters that could break the command line', () => {
    expect(() => storeSpec('svc', 'acct', 'a"b')).toThrow();
    expect(() => storeSpec('svc', 'acct', 'a\nb')).toThrow();
  });
  it.skipIf(process.platform !== 'darwin')('round-trips through a throwaway keychain entry', async () => {
    const svc = `glr-test-${process.pid}`;
    try {
      await storeSecret(svc, 't', 'abc123+/=');
      const r = spawnSync('security', ['find-generic-password', '-s', svc, '-a', 't', '-w'], { encoding: 'utf8' });
      expect(r.stdout.trim()).toBe('abc123+/=');
    } finally {
      spawnSync('security', ['delete-generic-password', '-s', svc, '-a', 't']);
    }
  });
});
