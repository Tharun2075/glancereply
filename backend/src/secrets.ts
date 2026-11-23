// Secrets by NAME only (BUILD-SPEC §9). Values are read at runtime via
// secret-get, kept in memory, never printed, logged or written to disk.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const SECRET_GET = process.env.SECRET_GET ?? `${process.env.HOME}/.workflow/bin/secret-get`;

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
