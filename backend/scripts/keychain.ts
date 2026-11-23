import { spawn } from 'node:child_process';

// The secret goes to `security -i` on stdin, never into argv (argv is visible in `ps`).
export function storeSpec(service: string, account: string, value: string): { args: string[]; stdin: string } {
  for (const part of [service, account, value]) {
    if (/["\\\r\n\0]/.test(part)) throw new Error('keychain: unsupported character in value');
  }
  return {
    args: ['-i'],
    stdin: `add-generic-password -U -s "${service}" -a "${account}" -w "${value}"\n`,
  };
}

export function storeSecret(service: string, account: string, value: string): Promise<void> {
  const { args, stdin } = storeSpec(service, account, value);
  return new Promise((resolve, reject) => {
    const p = spawn('security', args, { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 && !/error|fail/i.test(err) ? resolve() : reject(new Error(`security exited ${code}`))));
    p.stdin.end(stdin);
  });
}
