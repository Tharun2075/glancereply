import { describe, expect, it } from 'vitest';
import { Brain, clip, FALLBACK_DRAFTS, needsCheck, NotOptedIn, LlmUnavailable } from '../src/claude.js';
import type { InboxChat } from '../src/types.js';
import { fakeLlm } from './fakeLlm.js';

const chat = (chatId: string, texts: string[], date = 1, sender = `S${chatId}`): InboxChat => ({
  chatId,
  sender,
  unread: texts.length,
  messages: texts.map((text, i) => ({ msgId: i + 1, text, date: date + i })),
});
const OPT = () => ['1', '2'];

describe('claude (§8)', () => {
  it('1 only opted-in text reaches the model (T13)', async () => {
    const f = fakeLlm(['{"ranked":[{"index":0,"score":80,"reasons":["question"]},{"index":1,"score":10,"reasons":[]}]}']);
    const b = new Brain(f.llm, OPT);
    const chats = [chat('1', ['are you free?']), chat('99', ['PRIVATE_SECRET_TEXT']), chat('2', ['newsletter'])];
    const r = await b.rank(chats);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].user).not.toContain('PRIVATE_SECRET_TEXT');
    expect(f.calls[0].model).toBe('claude-haiku-5-5');
    expect(f.calls[0].maxTokens).toBe(1500);
    expect(r.map((x) => chats[x.index].chatId)).toEqual(['1', '2']);
    await expect(b.draft(chat('99', ['PRIVATE_SECRET_TEXT']))).rejects.toBeInstanceOf(NotOptedIn);
    await expect(b.tidy('99', 'hello')).rejects.toBeInstanceOf(NotOptedIn);
    expect(f.calls).toHaveLength(1);
    await expect(new Brain(null, OPT).draft(chat('1', ['x']))).rejects.toBeInstanceOf(LlmUnavailable);
  });

  it('2 0 and 1 chats skip the model; ties go newest first', async () => {
    const f = fakeLlm(['{"ranked":[{"index":0,"score":50,"reasons":["a","b","c","d"]},{"index":1,"score":50,"reasons":["a very very long reason text here"]}]}']);
    const b = new Brain(f.llm, OPT);
    expect(await b.rank([])).toEqual([]);
    expect(await b.rank([chat('1', ['hi'])])).toEqual([{ index: 0, score: 100, reasons: ['only unread chat'] }]);
    expect(f.calls).toHaveLength(0);
    const r = await b.rank([chat('1', ['old'], 10), chat('2', ['new'], 20)]);
    expect(r[0].index).toBe(1);
    expect(r[0].reasons[0].length).toBeLessThanOrEqual(24);
    expect(r[1].reasons).toHaveLength(3);
  });

  it('3 draft limits + check guard', async () => {
    const f = fakeLlm([
      'Sure! {"gist":"Wants to know if you can meet for lunch at the cafe on Main Street","drafts":[' +
        '{"text":"Yes, see you at 1 at the cafe there","check":false},' +
        '{"text":"Could we do 3pm instead?","check":false},' +
        '{"text":"Sorry, cannot make it","check":false}]} trailing',
    ]);
    const b = new Brain(f.llm, OPT);
    const r = await b.draft(chat('1', ['Lunch at 1 today?']));
    expect(f.calls[0].model).toBe('claude-sonnet-5-5');
    expect(f.calls[0].user.startsWith('Thread (oldest first):\nS1: Lunch at 1 today?')).toBe(true);
    expect(r.gist.length).toBeLessThanOrEqual(40);
    expect(r.drafts).toHaveLength(3);
    for (const d of r.drafts) expect(d.text.length).toBeLessThanOrEqual(30);
    expect(r.drafts.map((d) => d.check)).toEqual([false, true, false]);
    expect(r.drafts.every((d) => d.aiGenerated)).toBe(true);
  });

  it('3b model check flag on a time already in the thread is dropped; new commitments keep it', async () => {
    const f = fakeLlm([
      '{"gist":"Asks if 4:15 works","drafts":[' +
        '{"text":"Yes, 4:15 works, see you then","check":true},' +
        '{"text":"I\'ll bring the contract","check":true},' +
        '{"text":"Can we do 5 instead?","check":true}]}',
    ]);
    const r = await new Brain(f.llm, OPT).draft(chat('1', ['Does 4:15 work for the call?']));
    expect(r.drafts.map((d) => d.check)).toEqual([false, true, true]);
  });

  it('4 fallback padding and gist fallback', async () => {
    const b1 = new Brain(fakeLlm(['{"gist":"","drafts":[{"text":"Yes"}]}']).llm, OPT);
    const r1 = await b1.draft(chat('1', ['first', 'Can you send the file please, it is urgent for the client']));
    expect(r1.drafts.map((d) => d.text)).toEqual(['Yes', 'OK', 'Will reply later']);
    expect(r1.drafts.map((d) => d.aiGenerated)).toEqual([true, false, false]);
    expect(r1.gist).toBe('Can you send the file please, it is');
    const r2 = await new Brain(fakeLlm(['not json at all']).llm, OPT).draft(chat('1', ['hey?']));
    expect(r2.drafts.map((d) => d.text)).toEqual(FALLBACK_DRAFTS);
    expect(r2.gist).toBe('hey');
  });

  it('4b cut-off reply is retried once before stock fallbacks', async () => {
    const f = fakeLlm(['{"gist":"Asks the price","dra', '{"gist":"Asks the price","drafts":[{"text":"Let me check"},{"text":"Can we talk later?"},{"text":"Send me details"}]}']);
    const r = await new Brain(f.llm, OPT).draft(chat('1', ['How much for the logo?']));
    expect(f.calls).toHaveLength(2);
    expect(r.drafts.every((d) => d.aiGenerated)).toBe(true);
    expect(f.calls[0].maxTokens).toBeGreaterThanOrEqual(1000);
    const g = fakeLlm(['{"gist":"x","drafts":[{"text":"Yes"}]}']);
    await new Brain(g.llm, OPT).draft(chat('1', ['ok?']));
    expect(g.calls).toHaveLength(1);
  });

  it('5 clip and needsCheck', () => {
    expect(clip('  hello   big\n world, ', 40)).toBe('hello big world');
    expect(clip('one two three four', 9)).toBe('one two');
    expect(clip('Wait...', 30)).toBe('Wait');
    expect(needsCheck('Yes, I\'ll be there at 8', 'Dinner at 8pm?')).toEqual({ check: false, soft: true });
    expect(needsCheck('Yes at 8:00', 'come at 8')).toEqual({ check: false, soft: false });
    expect(needsCheck('I can pay $50', 'can you help?').check).toBe(true);
    expect(needsCheck('Sure, tomorrow', 'can you help?').check).toBe(true);
    expect(needsCheck('Sure, tomorrow', 'tomorrow ok?').check).toBe(false);
    expect(needsCheck('Send 1,500', 'it costs 1500').check).toBe(false);
    expect(needsCheck('5k is fine', 'offer 5000').check).toBe(false);
  });

  it('T10 /tidy never adds tokens', async () => {
    const adds = fakeLlm(['{"text":"Send the invoice tonight at 5pm for $200","check":false}']);
    const b = new Brain(adds.llm, OPT);
    const r = await b.tidy('1', 'um send the uh invoice tonight');
    expect(adds.calls[0].maxTokens).toBe(400);
    expect(r.tidied).toBe(false);
    expect(r.text).not.toMatch(/5|\$|200/);
    expect(r.text).toBe('um send the uh invoice tonight');
    const good = new Brain(fakeLlm(['{"text":"Send the invoice tonight.","check":false}']).llm, OPT);
    const g = await good.tidy('1', 'um send the uh invoice tonight');
    expect(g).toEqual({ text: 'Send the invoice tonight', check: true, tidied: true });
  });
});
