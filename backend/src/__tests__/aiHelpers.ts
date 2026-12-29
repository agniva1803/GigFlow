import request from 'supertest';
import { createApp } from '../app';
import { getConfig, AppConfig } from '../config/env';
import { LlmClient, LlmRequest, LlmResponse, AssistantBlock, ToolResultBlock } from '../services/ai/llm';
import { TestUser, auth } from './helpers';

/** A model that replays a script. Each entry is a response, or a function of the request (to react to earlier tool results). */
export type Step = LlmResponse | ((req: LlmRequest, n: number) => LlmResponse | Promise<LlmResponse>);

export class ScriptedLlm implements LlmClient {
  requests: LlmRequest[] = [];
  constructor(private readonly steps: Step[], private readonly repeatLast = false) {}
  async createMessage(req: LlmRequest): Promise<LlmResponse> {
    // Snapshot: the agent keeps pushing onto the same messages array after the call returns.
    this.requests.push({ ...req, messages: JSON.parse(JSON.stringify(req.messages)) });
    const n = this.requests.length - 1;
    const step = this.steps[Math.min(n, this.steps.length - 1)];
    if (n >= this.steps.length && !this.repeatLast) throw new Error('ScriptedLlm: script exhausted');
    return typeof step === 'function' ? step(req, n) : step;
  }
}

export const usage = (i = 100, o = 20) => ({ inputTokens: i, outputTokens: o });
export const say = (text: string, stopReason: LlmResponse['stopReason'] = 'end_turn'): LlmResponse => ({
  content: [{ type: 'text', text }],
  stopReason,
  usage: usage(),
});
let seq = 0;
export const call = (...calls: { name: string; input: unknown }[]): LlmResponse => ({
  content: calls.map((c): AssistantBlock => ({ type: 'tool_use', id: `tu_${++seq}`, name: c.name, input: c.input })),
  stopReason: 'tool_use',
  usage: usage(),
});

export const aiConfig = (over: Partial<AppConfig['ai']> = {}): AppConfig['ai'] => ({
  enabled: true,
  provider: 'anthropic',
  apiKey: 'test-key-not-real-0123456789',
  model: 'test-model',
  maxSteps: 6,
  stepTimeoutMs: 30000,
  totalTimeoutMs: 90000,
  maxOutputTokens: 1000,
  dailyTokenLimit: 1_000_000,
  ...over,
});

export const aiApp = (llm: LlmClient | null, ai: Partial<AppConfig['ai']> = {}, rateLimit: Partial<AppConfig['rateLimit']> = {}) => {
  const base = getConfig();
  return createApp({ ...base, ai: aiConfig(ai), rateLimit: { ...base.rateLimit, ...rateLimit } }, { llm });
};

export const chat = (app: ReturnType<typeof aiApp>, u: TestUser, message: string, history: unknown[] = []) =>
  request(app).post('/api/ai/chat').set(auth(u)).send({ message, history });

/** The tool_result blocks the model was shown in request number `n` (the last user message). */
export const toolResultsIn = (llm: ScriptedLlm, n: number): ToolResultBlock[] => {
  const last = llm.requests[n].messages[llm.requests[n].messages.length - 1];
  return Array.isArray(last.content) ? (last.content as ToolResultBlock[]) : [];
};
export const allToolText = (llm: ScriptedLlm): string =>
  llm.requests.flatMap((_, n) => toolResultsIn(llm, n)).map((r) => r.content).join('\n');
