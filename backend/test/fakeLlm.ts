import type { Llm, LlmRequest } from '../src/claude.js';

/** Fake LLM: records every request, answers from a queue (or a function). */
export function fakeLlm(answers: (string | ((r: LlmRequest) => string))[]) {
  const calls: LlmRequest[] = [];
  const llm: Llm = async (req) => {
    calls.push(req);
    const a = answers.length > 1 ? answers.shift()! : answers[0];
    if (a === undefined) throw new Error('fakeLlm: no answer');
    return typeof a === 'function' ? a(req) : a;
  };
  return { llm, calls };
}
