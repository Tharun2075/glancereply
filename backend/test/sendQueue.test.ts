import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SendQueue } from '../src/sendQueue.js';
import { FakeTelegram } from './fakeTelegram.js';

const PEER = '42';
let tg: FakeTelegram;
let q: SendQueue;

beforeEach(() => {
  process.env.GLANCEREPLY_QUIET = '1';
  vi.useFakeTimers();
  tg = new FakeTelegram();
  q = new SendQueue(tg, { cancelWindowMs: 5000, takebackWindowMs: 60000 });
});
afterEach(() => vi.useRealTimers());

async function sent(text = 'Yes, 4 works') {
  const s = q.send(PEER, text);
  await vi.advanceTimersByTimeAsync(5000);
  const st = q.get(s.sendId)!;
  expect(st.state).toBe('sent');
  return st;
}

describe('send queue (T8)', () => {
  it('1 not sent before 5 s, sent at 5 s', async () => {
    const s = q.send(PEER, 'hello');
    expect(s.state).toBe('queued');
    expect((s as unknown as Record<string, unknown>).text).toBeUndefined();
    await vi.advanceTimersByTimeAsync(4999);
    expect(tg.calls.send).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(tg.calls.send).toBe(1);
    expect(q.get(s.sendId)!.state).toBe('sent');
  });

  it('2 cancel in window -> never sent', async () => {
    const s = q.send(PEER, 'hello');
    await vi.advanceTimersByTimeAsync(3000);
    expect(q.cancel(s.sendId).ok).toBe(true);
    await vi.advanceTimersByTimeAsync(10000);
    expect(tg.calls.send).toBe(0);
    expect(q.get(s.sendId)!.state).toBe('cancelled');
  });

  it('3 cancel after send is refused with current state', async () => {
    const s = await sent();
    const r = q.cancel(s.sendId);
    expect(r.ok).toBe(false);
    expect(r.state?.state).toBe('sent');
  });

  it('4 untouched take-back deletes', async () => {
    const s = await sent();
    const r = await q.takeback(s.sendId);
    expect(r.ok).toBe(true);
    expect(tg.calls.delete).toBe(1);
    expect(tg.exists(PEER, s.msgId!)).toBe(false);
    expect(q.get(s.sendId)!.state).toBe('taken_back');
  });

  it('5 edited -> refused', async () => {
    const s = await sent();
    tg.edit(PEER, s.msgId!);
    const r = await q.takeback(s.sendId);
    expect(r).toMatchObject({ ok: false, reason: 'edited', also: [], hint: 'Edited on phone - open on phone' });
    expect(tg.calls.delete).toBe(0);
  });

  it('6 replied -> refused', async () => {
    const s = await sent();
    tg.incoming(PEER, 'ok!');
    const r = await q.takeback(s.sendId);
    expect(r).toMatchObject({ ok: false, reason: 'replied' });
    expect(tg.calls.delete).toBe(0);
  });

  it('7 edited + reacted -> one refusal with also list', async () => {
    const s = await sent();
    tg.edit(PEER, s.msgId!);
    tg.react(PEER, s.msgId!);
    const r = await q.takeback(s.sendId);
    expect(r).toMatchObject({ ok: false, reason: 'edited', also: ['reacted'] });
  });

  it('8 reaction only -> reacted', async () => {
    const s = await sent();
    tg.react(PEER, s.msgId!, '❤');
    expect(await q.takeback(s.sendId)).toMatchObject({ ok: false, reason: 'reacted', also: [] });
  });

  it('9 two-hop reply (reply to a later message) -> replied', async () => {
    const s = await sent();
    const mine2 = tg.outgoing(PEER, 'also this');
    tg.incoming(PEER, 'sure', mine2);
    expect(await q.takeback(s.sendId)).toMatchObject({ ok: false, reason: 'replied' });
  });

  it('10 own quote (our later message replies to ours) -> replied', async () => {
    const s = await sent();
    tg.outgoing(PEER, 'see above', s.msgId!);
    expect(await q.takeback(s.sendId)).toMatchObject({ ok: false, reason: 'replied' });
    expect(tg.calls.delete).toBe(0);
  });

  it('11 two concurrent take-backs -> exactly one delete', async () => {
    const s = await sent();
    tg.deleteDelayMs = 200;
    const a = q.takeback(s.sendId);
    const b = q.takeback(s.sendId);
    await vi.advanceTimersByTimeAsync(300);
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra.ok).toBe(true);
    expect(rb.ok).toBe(true);
    expect(tg.calls.delete).toBe(1);
    expect(await q.takeback(s.sendId)).toMatchObject({ ok: false, reason: 'gone' });
    expect(tg.calls.delete).toBe(1);
  });

  it('12 deleted elsewhere -> gone', async () => {
    const s = await sent();
    tg.remove(PEER, s.msgId!);
    expect(await q.takeback(s.sendId)).toMatchObject({ ok: false, reason: 'gone', hint: 'Already gone' });
  });

  it('13 expired -> refused with zero Telegram reads', async () => {
    const s = await sent();
    await vi.advanceTimersByTimeAsync(60001);
    const r = await q.takeback(s.sendId);
    expect(r).toMatchObject({ ok: false, reason: 'expired' });
    expect(tg.calls.getMessage + tg.calls.getMessagesAfter + tg.calls.delete).toBe(0);
  });

  it('14 not_sent while queued, unknown for a bad id', async () => {
    const s = q.send(PEER, 'x');
    expect(await q.takeback(s.sendId)).toMatchObject({ ok: false, reason: 'not_sent', hint: 'Not sent yet - cancel instead' });
    expect(await q.takeback('nope')).toMatchObject({ ok: false, reason: 'unknown' });
    expect(q.cancel('nope')).toEqual({ ok: false, state: null });
  });

  it('15 failed read releases the lock and rethrows; retry works', async () => {
    const s = await sent();
    tg.failNextRead = true;
    await expect(q.takeback(s.sendId)).rejects.toThrow('FAKE_READ_FAILED');
    const r = await q.takeback(s.sendId);
    expect(r.ok).toBe(true);
    expect(tg.calls.delete).toBe(1);
  });

  it('16 no text left in memory after send, cancel or failure', async () => {
    const a = q.send(PEER, 'secret words');
    expect(q.holdsText(a.sendId)).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(q.holdsText(a.sendId)).toBe(false);
    const b = q.send(PEER, 'more words');
    q.cancel(b.sendId);
    expect(q.holdsText(b.sendId)).toBe(false);
    tg.failSend = true;
    const c = q.send(PEER, 'fails');
    await vi.advanceTimersByTimeAsync(5000);
    expect(q.get(c.sendId)!.state).toBe('failed');
    expect(q.holdsText(c.sendId)).toBe(false);
    expect(JSON.stringify(q.get(a.sendId))).not.toContain('secret');
    expect(() => q.send(PEER, '   ')).toThrow();
  });
});
