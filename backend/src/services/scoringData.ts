import { Types, trusted } from 'mongoose';
import Lead from '../models/Lead';
import Task from '../models/Task';
import Activity from '../models/Activity';
import { Actor, visibilityFilter } from '../policies/leadAccess';
import { listStages } from './stages';
import { daysInStage, LeadRow } from './analytics';
import { scoreLead, ScoreResult, ScoreInput } from './scoring';

/**
 * Gathers what `scoreLead` needs for the leads an actor may see, then calls the
 * pure function. Everything is scoped by `visibilityFilter`, so scores (and the
 * source win-rates behind them) never use leads the person could not open.
 */
export const SCORING_MAX_LEADS = 5000;
const ACTIVITY_SCAN_LIMIT = 50000;
const DAY_MS = 24 * 3600 * 1000;

type Row = LeadRow & { _id: Types.ObjectId; email?: string };

export interface ScoredLead {
  id: string;
  name: string;
  stage: string;
  source: string;
  daysInStage: number;
  result: ScoreResult;
}

interface Context {
  rows: Row[];
  truncated: boolean;
  inputs: Map<string, ScoreInput>;
  stageLabel: Map<string, string>;
  kindOf: Map<string, 'open' | 'won' | 'lost'>;
}

const wholeDays = (from: Date, now: Date): number => Math.max(0, Math.floor((now.getTime() - from.getTime()) / DAY_MS));

const build = async (actor: Actor, now: Date): Promise<Context> => {
  const [stages, found] = await Promise.all([
    listStages(),
    Lead.find(visibilityFilter(actor))
      .select('name status source createdBy assignedTo createdAt stageEnteredAt')
      .sort({ createdAt: -1 })
      .limit(SCORING_MAX_LEADS + 1)
      .lean<Row[]>(),
  ]);
  const truncated = found.length > SCORING_MAX_LEADS;
  const rows = truncated ? found.slice(0, SCORING_MAX_LEADS) : found;

  const kindOf = new Map(stages.map((s) => [s.key, s.kind]));
  const labelOf = new Map(stages.map((s) => [s.key, s.label]));
  const openKeys = stages.filter((s) => s.kind === 'open').map((s) => s.key);

  // Win rates per source, from closed leads this person can see.
  const bySource = new Map<string, { closed: number; won: number }>();
  const overall = { closed: 0, won: 0 };
  for (const l of rows) {
    const kind = kindOf.get(l.status) ?? 'open';
    if (kind === 'open') continue;
    const s = bySource.get(l.source) ?? { closed: 0, won: 0 };
    s.closed += 1;
    overall.closed += 1;
    if (kind === 'won') {
      s.won += 1;
      overall.won += 1;
    }
    bySource.set(l.source, s);
  }

  const openRows = rows.filter((l) => (kindOf.get(l.status) ?? 'open') === 'open');
  const ids = openRows.map((l) => l._id);

  // Last activity per lead. Read newest-first and keep the first row seen per lead: this avoids $group/$max
  // (unsupported by the FerretDB used for local tests) and stays bounded. If the bound is hit, a very quiet
  // lead can only look *staler* than it is (it falls back to its creation date), never fresher.
  const lastActivity = new Map<string, Date>();
  if (ids.length > 0) {
    const acts = await Activity.find({ lead: trusted({ $in: ids }) })
      .sort({ createdAt: -1 })
      .select('lead createdAt')
      .limit(ACTIVITY_SCAN_LIMIT)
      .lean<{ lead: Types.ObjectId; createdAt: Date }[]>();
    for (const a of acts) {
      const k = String(a.lead);
      if (!lastActivity.has(k)) lastActivity.set(k, a.createdAt);
    }
  }

  // Open follow-ups per lead (anyone's: a teammate's scheduled step is still a next step).
  const open = new Map<string, number>();
  const overdue = new Map<string, number>();
  if (ids.length > 0) {
    const tasks = await Task.find({ lead: trusted({ $in: ids }), completedAt: null }).select('lead dueAt').limit(50000).lean<{ lead: Types.ObjectId; dueAt: Date }[]>();
    for (const t of tasks) {
      const k = String(t.lead);
      open.set(k, (open.get(k) ?? 0) + 1);
      if (t.dueAt.getTime() < now.getTime()) overdue.set(k, (overdue.get(k) ?? 0) + 1);
    }
  }

  const inputs = new Map<string, ScoreInput>();
  for (const l of openRows) {
    const id = String(l._id);
    const idx = Math.max(0, openKeys.indexOf(l.status));
    inputs.set(id, {
      stage: { kind: 'open', label: labelOf.get(l.status) ?? l.status, openIndex: idx, openCount: Math.max(1, openKeys.length) },
      daysInStage: daysInStage(l, now),
      daysSinceActivity: wholeDays(lastActivity.get(id) ?? l.createdAt, now),
      openFollowUps: open.get(id) ?? 0,
      overdueFollowUps: overdue.get(id) ?? 0,
      source: l.source,
      sourceStats: bySource.get(l.source) ?? { closed: 0, won: 0 },
      overallStats: overall,
    });
  }
  return { rows, truncated, inputs, stageLabel: labelOf, kindOf };
};

const closedResult = (kind: 'won' | 'lost', label: string): ScoreResult =>
  scoreLead({
    stage: { kind, label, openIndex: 0, openCount: 1 },
    daysInStage: 0,
    daysSinceActivity: 0,
    openFollowUps: 0,
    overdueFollowUps: 0,
    source: '',
    sourceStats: { closed: 0, won: 0 },
    overallStats: { closed: 0, won: 0 },
  });

/** Top open leads by score. Ties: quieter lead first (needs more attention), then name. */
export const topPriorities = async (actor: Actor, limit: number, now = new Date()) => {
  const ctx = await build(actor, now);
  const scored: ScoredLead[] = ctx.rows
    .filter((l) => ctx.inputs.has(String(l._id)))
    .map((l) => {
      const input = ctx.inputs.get(String(l._id)) as ScoreInput;
      return { id: String(l._id), name: l.name, stage: l.status, source: l.source, daysInStage: input.daysInStage, result: scoreLead(input), quiet: input.daysSinceActivity };
    })
    .sort((a, b) => (b.result.score as number) - (a.result.score as number) || b.quiet - a.quiet || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((x) => ({ id: x.id, name: x.name, stage: x.stage, source: x.source, daysInStage: x.daysInStage, result: x.result }));
  return { leads: scored, scoredCount: ctx.inputs.size, truncated: ctx.truncated, generatedAt: now.toISOString() };
};

/** Score for one lead the caller has already been allowed to see. Won/lost leads come back as not applicable. */
export const scoreOne = async (actor: Actor, leadId: string, now = new Date()): Promise<ScoredLead | null> => {
  const ctx = await build(actor, now);
  const row = ctx.rows.find((l) => String(l._id) === leadId);
  if (!row) return null; // not visible (or beyond the cap)
  const input = ctx.inputs.get(leadId);
  return {
    id: leadId,
    name: row.name,
    stage: row.status,
    source: row.source,
    daysInStage: daysInStage(row, now),
    result: input ? scoreLead(input) : closedResult(ctx.kindOf.get(row.status) === 'lost' ? 'lost' : 'won', ctx.stageLabel.get(row.status) ?? row.status),
  };
};
