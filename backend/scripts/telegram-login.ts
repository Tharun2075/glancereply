// One-time Telegram login: asks for phone, code and 2FA password, then stores the
// session string in the keychain as `telegram-gramjs owner`. Never prints the session.
// Needs `telegram-api owner` (apiId:apiHash from https://my.telegram.org) stored first.
import { execFile } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { promisify } from 'node:util';
import { TelegramClient } from 'telegram';
import { LogLevel } from 'telegram/extensions/Logger.js';
import { StringSession } from 'telegram/sessions/index.js';
import { getSecret } from '../src/secrets.js';

const api = await getSecret('telegram-api', 'owner');
if (!api || !api.includes(':')) throw new Error('store telegram-api owner first: scripts/secret-put.sh telegram-api owner (value apiId:apiHash)');
const sep = api.indexOf(':');
const rl = createInterface({ input: process.stdin, output: process.stdout });
const client = new TelegramClient(new StringSession(''), Number(api.slice(0, sep)), api.slice(sep + 1), { connectionRetries: 3 });
client.setLogLevel(LogLevel.ERROR);
await client.start({
  phoneNumber: () => rl.question('Phone number (international format): '),
  phoneCode: () => rl.question('Login code from Telegram: '),
  password: () => rl.question('2FA password (empty if none): '),
  onError: (err) => console.error('login error:', err.message),
});
rl.close();
const session = String(client.session.save());
await client.disconnect();
await promisify(execFile)('security', ['add-generic-password', '-U', '-s', 'telegram-gramjs', '-a', 'owner', '-w', session]);
console.log('telegram session stored as telegram-gramjs owner');
process.exit(0);
