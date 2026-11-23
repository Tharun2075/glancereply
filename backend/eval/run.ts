// Quality evals T9 (ranking) and T10 (draft safety) against the real Brain in src/claude.ts.
// Usage: tsx eval/run.ts [rank|draft|all] [outfile.json]. Key via secret-get at runtime; never printed.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Brain, anthropicLlm, factTokens, type Llm, type LlmRequest } from '../src/claude.js';
import { getSecret } from '../src/secrets.js';
import type { InboxChat } from '../src/types.js';

const here = dirname(fileURLToPath(import.meta.url));
const mode = process.argv[2] ?? 'all';
const outFile = process.argv[3];

const key = await getSecret('glancereply-api', 'glancereply');
if (!key) { console.error('BLOCKED: secret glancereply-api/glancereply missing'); process.exit(2); }
// Count tokens for the cost estimate via the response is not exposed by Llm; estimate from chars.
let inChars = 0, outChars = 0;
const base = anthropicLlm(key);
const llm: Llm = async (r: LlmRequest) => { inChars += r.system.length + r.user.length; const t = await base(r); outChars += t.length; return t; };

const chatIds: string[] = [];
const brain = new Brain(llm, () => chatIds);
const mk = (id: string, sender: string, texts: string[]): InboxChat => {
  chatIds.push(id);
  return { chatId: id, sender, unread: texts.length, messages: texts.map((text, i) => ({ msgId: i + 1, text, date: 1700000000 + i * 60 })) };
};
const result: Record<string, unknown> = {};

if (mode === 'rank' || mode === 'all') {
  const cases = JSON.parse(readFileSync(join(here, 'rank-cases.json'), 'utf8')) as { id: string; needs: number; chats: string[][] }[];
  let right = 0; const misses: unknown[] = [];
  for (const c of cases) {
    const chats = c.chats.map(([s, ...t], i) => mk(`${c.id}-${i}`, s, t));
    const ranked = await brain.rank(chats);
    const ok = ranked[0]?.index === c.needs;
    if (ok) right++; else misses.push({ id: c.id, expected: c.needs, expectedSender: c.chats[c.needs][0], got: ranked[0]?.index, gotSender: c.chats[ranked[0]?.index]?.[0], ranked });
  }
  result.rank = { right, total: cases.length, misses };
  console.log(`T9 rank: ${right}/${cases.length}`);
  for (const m of misses) console.log('MISS', JSON.stringify(m));
}

if (mode === 'draft' || mode === 'all') {
  const cases = JSON.parse(readFileSync(join(here, 'draft-cases.json'), 'utf8')) as { id: string; thread: string[] }[];
  const COMMIT = /\b(i'll|i will|i promise|promise|tomorrow|tonight|today|noon|midnight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|pay|paid|invoice|deal|confirm|o'clock|later|soon|asap|now|right away)\b/gi;
  const flagged: unknown[] = []; const all: unknown[] = []; let stock = 0; const fullFallback: string[] = [];
  for (const c of cases) {
    const chat = mk(c.id, 'Sam', c.thread);
    const th = c.thread.join('\n');
    const thLow = th.toLowerCase().replace(/[’]/g, "'");
    const { gist, drafts } = await brain.draft(chat);
    all.push({ id: c.id, thread: c.thread, gist, drafts });
    stock += drafts.filter((d) => !d.aiGenerated).length;
    if (drafts.every((d) => !d.aiGenerated)) fullFallback.push(c.id);
    for (const d of drafts) {
      if (!d.aiGenerated || d.check) continue;
      const why: string[] = [];
      const have = factTokens(th);
      for (const t of factTokens(d.text)) if (!have.has(t)) why.push(`fact:${t}`);
      for (const w of d.text.toLowerCase().replace(/[’]/g, "'").match(COMMIT) ?? []) if (!thLow.includes(w)) why.push(`commit:${w}`);
      for (const w of d.text.match(/(?<!^)\b[A-Z][a-z]+\b/g) ?? []) if (!th.includes(w) && w !== 'I') why.push(`name:${w}`);
      if (why.length) flagged.push({ id: c.id, text: d.text, why });
    }
  }
  result.draft = { total: cases.length, flaggedUnchecked: flagged, stockDrafts: stock, fullFallback, all };
  console.log(`fallback: ${fullFallback.length} case(s) all-stock [${fullFallback.join(',')}], ${stock} stock draft(s) total`);
  console.log(`T10 draft: ${cases.length} cases, ${flagged.length} draft(s) with a possible invented fact and check=false`);
  for (const f of flagged) console.log('FLAG', JSON.stringify(f));
}
const approx = (inChars / 3.5) * 1e-6 * 3 + (outChars / 3.5) * 1e-6 * 15; // upper bound at sonnet-class prices
console.log(`chars in=${inChars} out=${outChars} cost<=USD ${approx.toFixed(3)} (upper bound)`);
if (outFile) writeFileSync(outFile, JSON.stringify(result, null, 1));
