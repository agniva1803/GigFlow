import { z } from 'zod';
import { Types, trusted } from 'mongoose';
import Lead from '../../models/Lead';
import Activity from '../../models/Activity';
import Task from '../../models/Task';
import PendingAction from '../../models/PendingAction';
import { Actor, leadAccess, visibilityFilter } from '../../policies/leadAccess';
import { taskAccess } from '../../policies/taskAccess';
import { buildListFilter } from '../../schemas/leadQuery';
import { assertStage } from '../stages';
import { buildOverview, daysInStage } from '../analytics';
import { visibleTasks, parseTitle, parseDue, parseNotes } from '../tasks';
import { scoreOne, topPriorities } from '../scoringData';
import { AppError } from '../../utils/errors';
import { wrapUntrusted } from './untrusted';
import { LlmToolSpec } from './llm';

/**
 * The copilot's tools. Rules every tool follows:
 *  1. The acting user comes from the authenticated request (ctx.actor) — never
 *     from model-supplied arguments. There is no "userId" parameter anywhere.
 *  2. Lead access goes through policies/leadAccess, the same module the REST
 *     API uses. A lead the user cannot see is reported exactly like one that
 *     does not exist.
 *  3. Inputs are validated with strict zod schemas (unknown keys are rejected).
 *  4. Nothing here sends email, deletes, or changes an existing lead. The only
 *     write (create_followup_task) creates a PendingAction that a human must approve.
 */
export interface EmailDraft {
  leadId: string;
  to: string;
  subject: string;
  body: string;
  sent: false;
}
export interface PendingProposal {
  id: string;
  summary: string;
  tool: string;
  expiresAt: string;
}
export interface ToolContext {
  actor: Actor;
  now: Date;
  sink: { drafts: EmailDraft[]; pending: PendingProposal[] };
}

type Kind = 'read' | 'draft' | 'write';
export interface ToolDef {
  name: string;
  description: string;
  kind: Kind;
  schema: z.ZodType;
  run: (ctx: ToolContext, rawInput: unknown) => Promise<unknown>;
}

const defineTool = <S extends z.ZodType>(def: {
  name: string;
  description: string;
  kind: Kind;
  schema: S;
  run: (ctx: ToolContext, input: z.infer<S>) => Promise<unknown>;
}): ToolDef => ({ ...def, run: (ctx, raw) => def.run(ctx, def.schema.parse(raw)) });

const leadId = z.string().regex(/^[a-fA-F0-9]{24}$/, 'leadId must be a 24-character lead id from a previous tool result');
const NOT_FOUND = 'Lead not found, or you do not have access to it.';

const findVisibleLead = async (actor: Actor, id: string) => {
  const lead = await Lead.findById(id);
  if (!lead || lead.deletedAt || !leadAccess.canView(actor, lead)) throw new AppError(404, NOT_FOUND);
  return lead;
};

const nameOf = (ref: unknown): string | null =>
  ref && typeof ref === 'object' && 'name' in ref ? String((ref as { name: unknown }).name) : null;

export const MAX_PENDING_PER_USER = 10;
export const PENDING_TTL_MS = 30 * 60 * 1000;

const TOOLS: ToolDef[] = [
  defineTool({
    name: 'search_leads',
    kind: 'read',
    description:
      'Search the leads the user can see. Filter by free text (name or email), pipeline stage key, source, or only those assigned to the user. Returns up to `limit` leads, newest first, with the stage and how many days each has been in it.',
    schema: z.strictObject({
      query: z.string().trim().max(100).optional(),
      stage: z.string().trim().max(30).optional(),
      source: z.enum(['Website', 'Instagram', 'Referral']).optional(),
      assignedToMe: z.boolean().optional(),
      limit: z.number().int().min(1).max(20).default(10),
    }),
    run: async (ctx, input) => {
      if (input.stage) await assertStage(input.stage);
      const parts = [visibilityFilter(ctx.actor), buildListFilter({ status: input.stage, source: input.source, search: input.query })];
      if (input.assignedToMe) parts.push({ assignedTo: new Types.ObjectId(ctx.actor.id) });
      const leads = await Lead.find({ $and: parts }).sort({ createdAt: -1 }).limit(input.limit).lean();
      return {
        count: leads.length,
        leads: leads.map((l) => ({
          id: String(l._id),
          name: l.name,
          email: l.email,
          stage: l.status,
          source: l.source,
          daysInStage: daysInStage(l, ctx.now),
        })),
      };
    },
  }),

  defineTool({
    name: 'get_lead_details',
    kind: 'read',
    description: 'Get the full record of one lead by id: contact, stage, source, notes, owner, assignee, time in stage and open follow-ups.',
    schema: z.strictObject({ leadId }),
    run: async (ctx, input) => {
      const lead = await findVisibleLead(ctx.actor, input.leadId);
      await lead.populate([{ path: 'createdBy', select: 'name' }, { path: 'assignedTo', select: 'name' }]);
      const open = await Task.find({ lead: lead._id, completedAt: null }).sort({ dueAt: 1 }).limit(5).lean();
      return {
        id: String(lead._id),
        name: lead.name,
        email: lead.email,
        stage: lead.status,
        source: lead.source,
        notes: lead.notes ?? null,
        createdBy: nameOf(lead.createdBy),
        assignedTo: nameOf(lead.assignedTo),
        createdAt: lead.createdAt,
        daysInStage: daysInStage(lead, ctx.now),
        openFollowUps: open.map((t) => ({ title: t.title, dueAt: t.dueAt, overdue: t.dueAt < ctx.now })),
      };
    },
  }),

  defineTool({
    name: 'get_lead_activity',
    kind: 'read',
    description: "Get a lead's recent activity timeline (stage changes, assignments, follow-ups), newest first.",
    schema: z.strictObject({ leadId, limit: z.number().int().min(1).max(20).default(10) }),
    run: async (ctx, input) => {
      const lead = await findVisibleLead(ctx.actor, input.leadId);
      const entries = await Activity.find({ lead: lead._id }).sort({ createdAt: -1 }).limit(input.limit).populate('actor', 'name').lean();
      return {
        entries: entries.map((e) => ({ at: e.createdAt, by: nameOf(e.actor), action: e.action, message: e.message })),
      };
    },
  }),

  defineTool({
    name: 'get_pipeline_metrics',
    kind: 'read',
    description:
      'Pipeline summary for the leads the user can see: leads per stage with average days in stage, win rate, performance by source, ageing buckets and the leads waiting longest.',
    schema: z.strictObject({}),
    run: async (ctx) => {
      const o = await buildOverview(ctx.actor, ctx.now);
      return { total: o.total, funnel: o.funnel, conversion: o.conversion, bySource: o.bySource, ageing: o.ageing, truncated: o.truncated };
    },
  }),

  defineTool({
    name: 'get_overdue_followups',
    kind: 'read',
    description: "List the user's own overdue follow-up tasks, most overdue first.",
    schema: z.strictObject({ limit: z.number().int().min(1).max(20).default(10) }),
    run: async (ctx, input) => {
      const tasks = await visibleTasks(
        ctx.actor,
        { assignedTo: new Types.ObjectId(ctx.actor.id), completedAt: null, dueAt: trusted({ $lt: ctx.now }) },
        input.limit
      );
      return {
        count: tasks.length,
        followUps: tasks.map((t) => ({
          title: t.title,
          dueAt: t.dueAt,
          daysOverdue: Math.floor((ctx.now.getTime() - t.dueAt.getTime()) / 86400000),
          lead: { id: String((t.lead as { _id: unknown })._id), name: (t.lead as { name: string }).name },
        })),
      };
    },
  }),

  defineTool({
    name: 'get_lead_priorities',
    kind: 'read',
    description:
      "The user's open leads ranked by GigFlow's deterministic priority score (not by you). Each has score 0-100, band, the factors with points and reasons, and a next action. Use this for 'which leads should I focus on?'. Never invent or adjust a score: quote the returned numbers and reasons.",
    schema: z.strictObject({ limit: z.number().int().min(1).max(10).default(5) }),
    run: async (ctx, input) => {
      const r = await topPriorities(ctx.actor, input.limit, ctx.now);
      return {
        scoredOpenLeads: r.scoredCount,
        note: 'Score is a prioritisation heuristic, not a probability of winning.',
        leads: r.leads.map((l) => ({
          id: l.id,
          name: l.name,
          stage: l.stage,
          score: l.result.score,
          band: l.result.band,
          nextAction: l.result.nextAction?.text ?? null,
          factors: l.result.factors.map((f) => ({ factor: f.label, points: f.points, reason: f.reason })),
        })),
      };
    },
  }),

  defineTool({
    name: 'get_lead_score',
    kind: 'read',
    description: 'The deterministic priority score for ONE lead the user can see, with every factor, its points and its reason, plus the next action. Closed (won/lost) leads are not scored. Quote it; never recompute it.',
    schema: z.strictObject({ leadId }),
    run: async (ctx, input) => {
      await findVisibleLead(ctx.actor, input.leadId);
      const s = await scoreOne(ctx.actor, input.leadId, ctx.now);
      if (!s) throw new AppError(404, NOT_FOUND);
      const r = s.result;
      return {
        id: s.id,
        name: s.name,
        stage: s.stage,
        applicable: r.applicable,
        score: r.score,
        band: r.band,
        base: r.base,
        nextAction: r.nextAction?.text ?? null,
        factors: r.factors.map((f) => ({ factor: f.label, points: f.points, reason: f.reason })),
        note: r.disclaimer,
      };
    },
  }),

  defineTool({
    name: 'draft_followup_email',
    kind: 'draft',
    description:
      'Show the user an email DRAFT to a lead. You write the subject and body (after reading the lead). This does NOT send anything: the user reviews it and sends it themselves. Never say the email was sent.',
    schema: z.strictObject({
      leadId,
      subject: z.string().trim().min(1).max(150),
      body: z.string().trim().min(1).max(2000),
    }),
    run: async (ctx, input) => {
      const lead = await findVisibleLead(ctx.actor, input.leadId);
      const draft: EmailDraft = { leadId: String(lead._id), to: lead.email, subject: input.subject, body: input.body, sent: false };
      ctx.sink.drafts.push(draft);
      return { status: 'draft_shown_to_user', sent: false, note: 'The user can review, copy or open it in their mail app. It has NOT been sent.' };
    },
  }),

  defineTool({
    name: 'create_followup_task',
    kind: 'write',
    description:
      'PROPOSE a follow-up task on a lead. Nothing is created until the user approves it in the interface. The task is always assigned to the user. dueAt must be an ISO 8601 date-time in the future.',
    schema: z.strictObject({
      leadId,
      title: z.string().trim().min(1).max(200),
      dueAt: z.string().max(40),
      notes: z.string().trim().max(500).optional(),
    }),
    run: async (ctx, input) => {
      const lead = await findVisibleLead(ctx.actor, input.leadId);
      if (!taskAccess.canCreate(ctx.actor, lead)) throw new AppError(403, 'You do not have permission to add follow-ups to this lead.');
      // Same validators the REST endpoint uses, so a proposal that could never be approved is refused now.
      const title = parseTitle(input.title);
      const dueAt = parseDue(input.dueAt);
      const notes = parseNotes(input.notes);
      if (dueAt.getTime() < ctx.now.getTime()) throw new AppError(400, 'dueAt must be in the future.');

      const pendingCount = await PendingAction.countDocuments({ user: ctx.actor.id, status: 'pending', expiresAt: trusted({ $gt: ctx.now }) });
      if (pendingCount >= MAX_PENDING_PER_USER) throw new AppError(429, 'Too many proposals are waiting for approval. Ask the user to approve or reject some first.');

      const expiresAt = new Date(ctx.now.getTime() + PENDING_TTL_MS);
      // The summary the human approves is built here from validated values, not written by the model.
      const summary = `Create follow-up "${title}" on lead "${lead.name}", due ${dueAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
      const action = await PendingAction.create({
        user: ctx.actor.id,
        tool: 'create_followup_task',
        input: { leadId: String(lead._id), title, dueAt: dueAt.toISOString(), ...(notes ? { notes } : {}) },
        summary,
        lead: lead._id,
        expiresAt,
      });
      ctx.sink.pending.push({ id: String(action._id), summary, tool: 'create_followup_task', expiresAt: expiresAt.toISOString() });
      return { status: 'pending_approval', actionId: String(action._id), note: 'NOT created yet. The user must approve it in the interface. Tell them it is waiting for approval.' };
    },
  }),
];

export const TOOL_NAMES = TOOLS.map((t) => t.name);
const byName = new Map(TOOLS.map((t) => [t.name, t]));

export const toolSpecs = (): LlmToolSpec[] =>
  TOOLS.map((t) => {
    const { $schema, ...schema } = z.toJSONSchema(t.schema) as Record<string, unknown>;
    void $schema;
    return { name: t.name, description: t.description, input_schema: schema };
  });

export interface ToolOutcome {
  output: string;
  isError: boolean;
  tool: string;
}

/** Runs one tool call. Never throws: failures become an error result the model can read. */
export const executeTool = async (name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolOutcome> => {
  const tool = byName.get(name);
  if (!tool) return { tool: name, isError: true, output: wrapUntrusted({ error: `Unknown tool "${name}". Available: ${TOOL_NAMES.join(', ')}` }) };
  try {
    const data = await tool.run(ctx, rawInput);
    return { tool: name, isError: false, output: wrapUntrusted(data) };
  } catch (err) {
    if (err instanceof z.ZodError) {
      const issues = err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
      return { tool: name, isError: true, output: wrapUntrusted({ error: `Invalid input. ${issues}` }) };
    }
    if (err instanceof AppError) return { tool: name, isError: true, output: wrapUntrusted({ error: err.message }) };
    console.error(`[ai] tool "${name}" crashed:`, err);
    return { tool: name, isError: true, output: wrapUntrusted({ error: 'The tool failed unexpectedly.' }) };
  }
};

