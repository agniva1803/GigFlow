import { Types, trusted } from 'mongoose';
import AiUsage, { AiOutcome } from '../../models/AiUsage';
import { AppConfig } from '../../config/env';
import { AppError } from '../../utils/errors';

const DAY_MS = 24 * 3600 * 1000;

/** Tokens this user has spent in the last 24 hours. Summed in JS (bounded) so it also runs on FerretDB. */
export const tokensUsedToday = async (userId: string, now = new Date()): Promise<number> => {
  const rows = await AiUsage.find({ user: new Types.ObjectId(userId), createdAt: trusted({ $gte: new Date(now.getTime() - DAY_MS) }) })
    .select('inputTokens outputTokens')
    .limit(2000)
    .lean();
  return rows.reduce((sum, r) => sum + r.inputTokens + r.outputTokens, 0);
};

/** Per-user daily token cap. Checked before a request starts (a single in-flight request can overshoot slightly). */
export const assertWithinBudget = async (userId: string, ai: AppConfig['ai'], now = new Date()): Promise<number> => {
  const used = await tokensUsedToday(userId, now);
  if (used >= ai.dailyTokenLimit) {
    throw new AppError(429, 'You have reached today\'s Copilot usage limit. It resets on a rolling 24-hour basis.');
  }
  return ai.dailyTokenLimit - used;
};

export const estimateCostUsd = (ai: AppConfig['ai'], inputTokens: number, outputTokens: number): number | undefined => {
  if (ai.priceInputPerMTok === undefined || ai.priceOutputPerMTok === undefined) return undefined;
  return (inputTokens / 1e6) * ai.priceInputPerMTok + (outputTokens / 1e6) * ai.priceOutputPerMTok;
};

export interface UsageRecord {
  userId: string;
  ai: AppConfig['ai'];
  inputTokens: number;
  outputTokens: number;
  steps: number;
  tools: string[];
  durationMs: number;
  outcome: AiOutcome;
}

/** Persists one usage row and emits one structured log line. Contains no prompt or lead text. */
export const recordUsage = async (r: UsageRecord): Promise<{ costUsd?: number }> => {
  const costUsd = estimateCostUsd(r.ai, r.inputTokens, r.outputTokens);
  try {
    await AiUsage.create({
      user: r.userId,
      llmModel: r.ai.model,
      inputTokens: r.inputTokens,
      outputTokens: r.outputTokens,
      steps: r.steps,
      tools: r.tools,
      ...(costUsd !== undefined ? { costUsd } : {}),
      durationMs: r.durationMs,
      outcome: r.outcome,
    });
  } catch (err) {
    console.error('[ai] could not record usage:', err instanceof Error ? err.message : err);
  }
  console.log(
    `[ai] ${JSON.stringify({ user: r.userId, model: r.ai.model, in: r.inputTokens, out: r.outputTokens, steps: r.steps, tools: r.tools, costUsd: costUsd === undefined ? null : Number(costUsd.toFixed(6)), ms: r.durationMs, outcome: r.outcome })}`
  );
  return { costUsd };
};
