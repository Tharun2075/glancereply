// Secrets by NAME only. Values are read at runtime through a secret tool
// (default: scripts/secret-get.sh, the macOS keychain), kept in memory, never printed, logged or written to disk.
import { execFile } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const SECRET_GET = process.env.SECRET_GET || resolve(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'secret-get.sh');

/** Returns the secret value, or null when it is missing. Errors never carry the value. */
export async function getSecret(service: string, account: string): Promise<string | null> {
  try {
    const { stdout } = await run(SECRET_GET, [service, account], { timeout: 20000, maxBuffer: 1 << 20 });
    const v = stdout.trim();
    return v.length ? v : null;
  } catch {
    return null;
  }
}
