// Claude rank / draft / tidy. Docs: https://docs.anthropic.com/en/api/messages
// The opt-in guard runs before every prompt build (T13). Text stays in memory.
import Anthropic from '@anthropic-ai/sdk';
import type { Draft, InboxChat, RankedChat } from './types.js';

export const MODELS = { rank: 'claude-haiku-5-5', draft: 'claude-sonnet-5-5', tidy: 'claude-haiku-5-5' } as const;
export const FALLBACK_DRAFTS = ['OK', 'Will reply later', "Can't now, sorry"];

export interface LlmRequest {
  model: string;
  maxTokens: number;
  system: string;
  user: string;
}
/** Returns the model's text answer. Faked in tests. */
export type Llm = (req: LlmRequest) => Promise<string>;

export class LlmUnavailable extends Error {
  constructor() {
    super('llm_unavailable');
    this.name = 'LlmUnavailable';
  }
}
export class NotOptedIn extends Error {
  constructor() {
    super('not_opted_in');
    this.name = 'NotOptedIn';
  }
}

export function anthropicLlm(apiKey: string): Llm {
  const client = new Anthropic({ apiKey, maxRetries: 1, timeout: 30000 });
  return async ({ model, maxTokens, system, user }) => {
    // Thinking off: with it on, the model can spend the whole token budget thinking and return no text.
    // Sonnet 5.5 turns it off with 'between_tools' (no tools here, so no thinking); Haiku takes 'disabled'.
    const res = await client.messages.create({
      model,
      max_tokens: maxTokens,
      thinking: model.includes('sonnet') ? { type: 'between_tools' } : { type: 'disabled' },
      system,
      messages: [{ role: 'user', content: user }],
    });
    return res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  };
}

/** Collapse whitespace, cut at a word boundary, strip trailing punctuation. */
export function clip(s: string, max: number): string {
  let t = s.replace(/\s+/g, ' ').trim();
  if (t.length > max) {
    const cut = t.slice(0, max + 1);
    const sp = cut.lastIndexOf(' ');
    t = sp > 0 ? cut.slice(0, sp) : t.slice(0, max);
  }
  return t.replace(/[\s,;:.\-–—!?]+$/u, '').trim() || t.slice(0, max);
}

/** Text from the first "{" to the last "}", parsed; null on failure. */
export function parseJson<T>(raw: string): T | null {
  const a = raw.indexOf('{');
  const b = raw.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(raw.slice(a, b + 1)) as T;
  } catch {
    return null;
  }
}

const DAY_WORDS = new Set([
  'today', 'tonight', 'tomorrow', 'noon', 'midnight', 'weekdays', 'weekend',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
]);
const SOFT_WORDS = new Set(["i'll", 'i will', 'promise', 'pay', 'invoice', 'deal', 'confirm']);

/** Normalised fact tokens: numbers (8, 8:00 and 8pm → "8"; 1,500 → "1500"; 5k → "5000"), currency signs, day/time words. */
export function factTokens(s: string): Set<string> {
  const t = s.toLowerCase().replace(/[’']/g, "'");
  const out = new Set<string>();
  for (const c of t.match(/[$€£₹]/gu) ?? []) out.add(c);
  for (const m of t.matchAll(/(\d[\d,]*(?:\.\d+)?)(?::(\d{2}))?\s*(k|h|am|pm|o'clock)?\b/g)) {
    let n = m[1].replace(/,/g, '');
    if (m[3] === 'k') n = String(Number(n) * 1000);
    out.add(n);
    if (m[2] && m[2] !== '00') out.add(`${n}:${m[2]}`);
  }
  for (const w of t.match(/[a-z]+/g) ?? []) if (DAY_WORDS.has(w)) out.add(w);
  return out;
}

/** Deterministic guard: hard = a fact token in the draft that is not in the thread. Soft = commitment words. */
export function needsCheck(draft: string, thread: string): { check: boolean; soft: boolean } {
  const have = factTokens(thread);
  let check = false;
  for (const tok of factTokens(draft)) if (!have.has(tok)) check = true;
  const d = ` ${draft.toLowerCase().replace(/[’']/g, "'")} `;
  const th = ` ${thread.toLowerCase().replace(/[’']/g, "'")} `;
  let soft = false;
  for (const w of SOFT_WORDS) if (d.includes(` ${w} `) || d.includes(` ${w},`) || d.includes(` ${w}.`)) if (!th.includes(w)) soft = true;
  return { check, soft };
}

const RANK_SYSTEM = `You triage unread chats for someone wearing smart glasses. Score each chat 0-100 for "needs a reply now".
High: a direct question, a request, a deadline or time today, the user's name, a decision waiting on them.
Low: FYI, newsletter, promo, spam, small talk.
Answer JSON only: {"ranked":[{"index":0,"score":0,"reasons":["max 4 words"]}]}`;

const DRAFT_SYSTEM = `The user reads replies on smart glasses. Write JSON only:
{"gist":"what they want, max 40 chars","drafts":[{"text":"max 30 chars","check":false},{"text":"...","check":false},{"text":"...","check":false}]}
Exactly 3 drafts that differ: 1 yes, 2 an alternative, 3 a polite decline. Plain words, no emoji.
Never invent facts, numbers, times, dates, amounts or promises. Set check true only if a draft adds money, a time, a date or a commitment that is not already in the chat.`;

const TIDY_SYSTEM = `Fix dictation errors and filler words in the user's own reply. Keep their words and meaning.
Never add facts, numbers, times, dates, amounts or promises. Max 60 chars. Answer JSON only: {"text":"...","check":false}
Set check true if the text holds money, a time, a date or a commitment.`;

export class Brain {
  constructor(
    private readonly llm: Llm | null,
    private readonly optIn: () => string[],
  ) {}

  get available(): boolean {
    return this.llm !== null;
  }

  private need(): Llm {
    if (!this.llm) throw new LlmUnavailable();
    return this.llm;
  }

  private guard(chatId: string): void {
    if (!this.optIn().includes(chatId)) throw new NotOptedIn();
  }

  /** Ranks opted-in chats only; chats not opted in are dropped before the prompt. */
  async rank(chats: InboxChat[]): Promise<RankedChat[]> {
    const allowed = new Set(this.optIn());
    const safe = chats.filter((c) => allowed.has(c.chatId));
    if (safe.length === 0) return [];
    const newest = (i: number) => safe[i].messages.at(-1)?.date ?? 0;
    const order = (r: RankedChat[]) => r.sort((a, b) => b.score - a.score || newest(b.index) - newest(a.index));
    if (safe.length === 1) return [{ index: chats.indexOf(safe[0]), score: 100, reasons: ['only unread chat'] }];
    const user = safe
      .map((c, i) => [`[${i}] from ${c.sender}, ${c.unread} unread:`, ...c.messages.slice(-5).map((m) => `- ${m.text}`)].join('\n'))
      .join('\n\n');
    let ranked: RankedChat[];
    const parsed = parseJson<{ ranked?: { index?: unknown; score?: unknown; reasons?: unknown }[] }>(
      await this.need()({ model: MODELS.rank, maxTokens: 1500, system: RANK_SYSTEM, user }),
    );
    const seen = new Map<number, RankedChat>();
    for (const r of parsed?.ranked ?? []) {
      const i = Number(r.index);
      if (!Number.isInteger(i) || i < 0 || i >= safe.length || seen.has(i)) continue;
      const reasons = (Array.isArray(r.reasons) ? r.reasons : []).filter((x): x is string => typeof x === 'string');
      const score = Math.max(0, Math.min(100, Number(r.score) || 0));
      seen.set(i, { index: i, score, reasons: reasons.slice(0, 3).map((x) => clip(x, 24)).filter(Boolean) });
    }
    ranked = safe.map((_, i) => seen.get(i) ?? { index: i, score: 0, reasons: parsed ? [] : ['newest unread'] });
    ranked = order(ranked);
    // map back to the caller's indexes
    return ranked.map((r) => ({ ...r, index: chats.indexOf(safe[r.index]) }));
  }

  /** gist + exactly 3 drafts; pads with fallbacks. Throws for chats not opted in. */
  async draft(chat: InboxChat): Promise<{ gist: string; drafts: Draft[] }> {
    this.guard(chat.chatId);
    const llm = this.need();
    const threadText = chat.messages.map((m) => m.text).join('\n');
    const user = ['Thread (oldest first):', ...chat.messages.map((m) => `${chat.sender}: ${m.text}`)].join('\n');
    type DraftReply = { gist?: unknown; drafts?: { text?: unknown; check?: unknown }[] };
    const ask = async () => parseJson<DraftReply>(await llm({ model: MODELS.draft, maxTokens: 1000, system: DRAFT_SYSTEM, user }));
    // One retry when the reply has no usable drafts (cut-off or non-JSON), before falling back to stock replies.
    let parsed = await ask();
    if (!Array.isArray(parsed?.drafts) || parsed.drafts.length === 0) parsed = await ask();
    const lastText = chat.messages.at(-1)?.text ?? '';
    const gist = typeof parsed?.gist === 'string' && parsed.gist.trim() ? clip(parsed.gist, 40) : clip(lastText, 40);
    const drafts: Draft[] = [];
    for (const d of Array.isArray(parsed?.drafts) ? parsed.drafts : []) {
      if (drafts.length === 3) break;
      if (typeof d?.text !== 'string') continue;
      const text = clip(d.text, 30);
      if (!text || drafts.some((x) => x.text.toLowerCase() === text.toLowerCase())) continue;
      // Model flag counts only when the guard also sees something new (hard fact or soft commitment word): thread times stay unflagged.
      const g = needsCheck(text, threadText);
      drafts.push({ text, check: g.check || (d.check === true && g.soft), aiGenerated: true });
    }
    for (const f of FALLBACK_DRAFTS) {
      if (drafts.length === 3) break;
      if (!drafts.some((x) => x.text.toLowerCase() === f.toLowerCase())) drafts.push({ text: f, check: false, aiGenerated: false });
    }
    return { gist, drafts };
  }

  /** Tidies the user's dictation. Never adds fact tokens: if the model adds one, the raw text is kept. */
  async tidy(chatId: string, raw: string): Promise<{ text: string; check: boolean; tidied: boolean }> {
    this.guard(chatId);
    const llm = this.need();
    const rawClean = clip(raw, 60);
    const parsed = parseJson<{ text?: unknown; check?: unknown }>(
      await llm({ model: MODELS.tidy, maxTokens: 400, system: TIDY_SYSTEM, user: raw }),
    );
    const hasFacts = factTokens(raw).size > 0;
    if (typeof parsed?.text !== 'string' || !parsed.text.trim()) return { text: rawClean, check: hasFacts, tidied: false };
    const text = clip(parsed.text, 60);
    if (needsCheck(text, raw).check) return { text: rawClean, check: hasFacts, tidied: false };
    return { text, check: parsed.check === true || factTokens(text).size > 0, tidied: true };
  }
}
