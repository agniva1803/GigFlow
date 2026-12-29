import { z } from 'zod';

const blankToUndefined = (v: unknown): unknown => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const iso = z.string().datetime({ offset: true });

/**
 * GET /tasks. "Today" depends on the viewer's time zone, which the server
 * does not know, so the client sends its own day boundaries (dayStart/dayEnd).
 */
export const taskListQuerySchema = z
  .object({
    scope: z.preprocess(blankToUndefined, z.enum(['mine', 'all']).default('mine')),
    state: z.preprocess(blankToUndefined, z.enum(['open', 'overdue', 'today', 'upcoming', 'done', 'all']).default('open')),
    assignee: z.preprocess(blankToUndefined, z.string().regex(/^[a-f0-9]{24}$/i).optional()),
    dayStart: z.preprocess(blankToUndefined, iso.optional()),
    dayEnd: z.preprocess(blankToUndefined, iso.optional()),
    limit: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(200).default(100)),
  })
  .refine((q) => q.state !== 'today' || (q.dayStart && q.dayEnd), {
    message: 'state=today requires dayStart and dayEnd (ISO timestamps)',
    path: ['state'],
  })
  .refine((q) => q.state !== 'upcoming' || q.dayEnd, {
    message: 'state=upcoming requires dayEnd (ISO timestamp)',
    path: ['state'],
  });
export type TaskListQuery = z.infer<typeof taskListQuerySchema>;

export const taskSummaryQuerySchema = z.object({
  dayEnd: z.preprocess(blankToUndefined, iso.optional()),
});
