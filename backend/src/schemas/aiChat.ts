import { z } from 'zod';

/**
 * Chat request body. History is plain text only — there is deliberately no way
 * to send tool_use / tool_result blocks, so a client cannot forge tool output.
 */
const turn = z.strictObject({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(4000),
});

export const chatBodySchema = z
  .strictObject({
    message: z.string().trim().min(1, 'message is required').max(2000),
    history: z.array(turn).max(20).default([]),
  })
  .superRefine((v, ctx) => {
    const h = v.history;
    if (h.length > 0) {
      if (h[0].role !== 'user') ctx.addIssue({ code: 'custom', path: ['history'], message: 'history must start with a user message' });
      if (h[h.length - 1].role !== 'assistant') ctx.addIssue({ code: 'custom', path: ['history'], message: 'history must end with an assistant message' });
      if (h.some((t, i) => i > 0 && t.role === h[i - 1].role)) ctx.addIssue({ code: 'custom', path: ['history'], message: 'history must alternate user/assistant' });
    }
    if (h.reduce((n, t) => n + t.content.length, 0) > 20000) ctx.addIssue({ code: 'custom', path: ['history'], message: 'history is too long' });
  });

export type ChatBody = z.infer<typeof chatBodySchema>;
