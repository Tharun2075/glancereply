// Live test on Saved Messages ("me") only. Run with the backend stopped (one process per StringSession).
// Prints PASS/FAIL lines; never prints message text or secrets.
import { randomBytes } from 'node:crypto';
import { Api } from 'telegram';
import { anthropicLlm, Brain } from '../src/claude.js';
import { loadConfig } from '../src/config.js';
import { getSecret } from '../src/secrets.js';
import { SendQueue } from '../src/sendQueue.js';
import { GramTelegram } from '../src/telegram.js';

const ME = 'me';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name: string, ok: boolean, extra = '') => {
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`);
};

async function findByNonce(tg: GramTelegram, nonce: string): Promise<Api.Message[]> {
  const msgs = await tg.client.getMessages(ME, { limit: 20 });
  return msgs.filter((m) => typeof m.message === 'string' && m.message.includes(nonce));
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  const tg = await GramTelegram.connect();
  let deletes = 0;
  const counted = Object.create(tg) as GramTelegram;
  counted.deleteMessages = async (p, ids, r) => {
    deletes++;
    return tg.deleteMessages(p, ids, r);
  };
  const q = new SendQueue(counted, { cancelWindowMs: cfg.cancelWindowMs, takebackWindowMs: cfg.takebackWindowMs });
  const wait = cfg.cancelWindowMs + 1500;
  const cleanup: number[] = [];
  try {
    // 1. cancel inside the window → never sent
    const n1 = `GR-live-cancel-${randomBytes(4).toString('hex')}`;
    const s1 = q.send(ME, `test ${n1}`);
    await sleep(1000);
    check('cancel ok', q.cancel(s1.sendId).ok);
    await sleep(wait);
    check('cancelled never sent', (await findByNonce(tg, n1)).length === 0);

    // 2. send goes out after the window
    const n2 = `GR-live-send-${randomBytes(4).toString('hex')}`;
    const t0 = Date.now();
    const s2 = q.send(ME, `test ${n2}`);
    await sleep(wait);
    const st2 = q.get(s2.sendId);
    check('sent after window', st2?.state === 'sent' && (await findByNonce(tg, n2)).length === 1, `${Date.now() - t0} ms`);

    // 3. two concurrent take-backs → one delete, message gone
    const [a, b] = await Promise.all([q.takeback(s2.sendId), q.takeback(s2.sendId)]);
    check('double take-back deletes once', a.ok && b.ok && deletes === 1, `deletes=${deletes}`);
    check('taken-back message gone', (await findByNonce(tg, n2)).length === 0);
    const again = await q.takeback(s2.sendId);
    check('third take-back refused gone', !again.ok && again.reason === 'gone');

    // 4. edited on the phone → take-back refused "edited"
    const n4 = `GR-live-edit-${randomBytes(4).toString('hex')}`;
    const s4 = q.send(ME, `test ${n4}`);
    await sleep(wait);
    const st4 = q.get(s4.sendId);
    if (st4?.msgId) {
      cleanup.push(st4.msgId);
      await tg.client.editMessage(ME, { message: st4.msgId, text: `test ${n4} edited` });
      const r4 = await q.takeback(s4.sendId);
      check('edited take-back refused', !r4.ok && r4.reason === 'edited', r4.ok ? 'ok' : r4.reason);
      check('edited message kept', (await findByNonce(tg, n4)).length === 1);
    } else check('edited take-back refused', false, `state=${st4?.state}`);

    // 5. live Claude call (one draft on a synthetic opted-in chat)
    const key = await getSecret('glancereply-api', 'glancereply');
    if (!key) check('claude draft live', false, 'no key: glancereply-api glancereply');
    else {
      const brain = new Brain(anthropicLlm(key), () => ['live-synthetic']);
      const t1 = Date.now();
      const d = await brain.draft({
        chatId: 'live-synthetic',
        sender: 'Anna',
        unread: 1,
        messages: [{ msgId: 1, text: 'Can you send the invoice tonight?', date: 1 }],
      });
      const ai = d.drafts.filter((x) => x.aiGenerated).length;
      check('claude draft live', d.drafts.length === 3 && ai >= 2 && d.gist.length > 0, `${ai} AI drafts, ${Date.now() - t1} ms`);
    }
  } catch (err) {
    fails++;
    console.log(`FAIL exception (${(err as Error).name}: ${(err as Error).message.slice(0, 120)})`);
  } finally {
    if (cleanup.length) await tg.deleteMessages(ME, cleanup, true).catch(() => undefined);
    await tg.close();
  }
  console.log(fails === 0 ? 'LIVE PASS' : `LIVE FAIL (${fails})`);
  process.exit(fails === 0 ? 0 : 1);
}

void main();
