import { Request, Response } from 'express';
import { AuthRequest } from '../types';
import { AppConfig } from '../config/env';
import { sendSuccess } from '../utils/response';
import { AppError, asyncHandler } from '../utils/errors';
import { LlmClient } from '../services/ai/llm';
import { runAgent } from '../services/ai/agent';
import { assertWithinBudget, recordUsage, tokensUsedToday } from '../services/ai/usage';
import { approveAction, listPending, rejectAction } from '../services/ai/actions';
import { chatBodySchema } from '../schemas/aiChat';

const actorOf = (req: Request) => {
  const u = (req as AuthRequest).user;
  if (!u) throw new AppError(401, 'Authentication required');
  return u;
};

export const createAiController = (cfg: AppConfig, llm: LlmClient | null) => {
  const requireEnabled = () => {
    if (!cfg.ai.enabled || !llm) throw new AppError(503, 'The AI Copilot is not configured on this server.');
  };

  const status = asyncHandler<AuthRequest>(async (req, res: Response) => {
    const actor = actorOf(req);
    const used = cfg.ai.enabled ? await tokensUsedToday(actor.id) : 0;
    sendSuccess(res, {
      enabled: cfg.ai.enabled,
      provider: cfg.ai.provider,
      model: cfg.ai.enabled ? cfg.ai.model : null,
      dailyTokenLimit: cfg.ai.dailyTokenLimit,
      tokensUsedToday: used,
    });
  });

  const chat = asyncHandler<AuthRequest>(async (req, res: Response) => {
    requireEnabled();
    const actor = actorOf(req);
    const parsed = chatBodySchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, 'Invalid request', parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
    }
    await assertWithinBudget(actor.id, cfg.ai);

    const result = await runAgent({ llm: llm as LlmClient, ai: cfg.ai, actor, history: parsed.data.history, message: parsed.data.message });
    const { costUsd } = await recordUsage({
      userId: actor.id,
      ai: cfg.ai,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      steps: result.steps,
      tools: result.trace.map((t) => t.tool),
      durationMs: result.durationMs,
      outcome: result.outcome,
    });

    sendSuccess(res, {
      answer: result.answer,
      outcome: result.outcome,
      trace: result.trace.map((t) => ({ tool: t.tool, ok: t.ok, ms: t.ms })),
      drafts: result.drafts,
      pendingActions: result.pending,
      usage: { ...result.usage, ...(costUsd !== undefined ? { costUsd } : {}) },
    });
  });

  const pending = asyncHandler<AuthRequest>(async (req, res: Response) => {
    sendSuccess(res, await listPending(actorOf(req)));
  });
  const approve = asyncHandler<AuthRequest>(async (req, res: Response) => {
    sendSuccess(res, await approveAction(actorOf(req), req.params['id'] as string), 'Approved');
  });
  const reject = asyncHandler<AuthRequest>(async (req, res: Response) => {
    sendSuccess(res, await rejectAction(actorOf(req), req.params['id'] as string), 'Rejected');
  });

  return { status, chat, pending, approve, reject };
};
