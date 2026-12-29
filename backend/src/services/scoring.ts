/**
 * Lead scoring: deterministic, explainable, and deliberately NOT an LLM.
 *
 * `scoreLead` is a pure function (no database, no clock, no randomness), so the
 * same input always gives the same output and every number can be traced:
 *
 *     rawScore = BASE + sum(factor.points)        score = clamp(rawScore, 0, 100)
 *
 * What the score IS: a transparent "how promising and how alive does this open
 * lead look right now" heuristic, to help someone decide where to look first.
 * What it is NOT: a probability of winning. The weights below are judgement
 * calls, not fitted to outcomes, and nothing here has been validated against
 * real win/loss data. Treat it as a sorting aid, not a forecast.
 *
 * Won and lost leads are not scored.
 */
export const SCORING_VERSION = 'v1';

export const SCORING_CONFIG = {
  base: 40,
  /** Points for the furthest open stage; earlier stages scale linearly down to 0. */
  stageMax: 25,
  /** [max days since last activity, points] checked in order; anything older gets `staleDefault`. */
  recency: [
    [3, 20],
    [7, 12],
    [14, 4],
    [30, -5],
  ] as ReadonlyArray<readonly [number, number]>,
  recencyStaleDefault: -15,
  /** Days in the current stage before a lead counts as stalled / badly stalled. */
  stalledDays: 14,
  stalledPenalty: -8,
  badlyStalledDays: 30,
  badlyStalledPenalty: -15,
  followUpScheduled: 10,
  followUpOverdue: -10,
  followUpNone: -5,
  /** A source is only judged once it has this many won+lost leads (and so does the whole pipeline). */
  minClosedForSource: 5,
  /** Points per 1.0 of difference between the source win rate and the overall win rate, capped at ±sourceCap. */
  sourceWeight: 30,
  sourceCap: 10,
  high: 70,
  medium: 45,
} as const;

export type Band = 'high' | 'medium' | 'low';
export type FactorKey = 'stage' | 'recency' | 'stalled' | 'follow_up' | 'source';

export interface Factor {
  key: FactorKey;
  label: string;
  points: number;
  reason: string;
}

export interface NextAction {
  code: 'complete_overdue' | 'schedule_follow_up' | 'reach_out' | 'unstick' | 'on_track';
  text: string;
}

export interface ScoreInput {
  stage: { kind: 'open' | 'won' | 'lost'; label: string; /** 0-based position among OPEN stages */ openIndex: number; openCount: number };
  daysInStage: number;
  /** Whole days since the last recorded activity (or since creation if none). */
  daysSinceActivity: number;
  openFollowUps: number;
  overdueFollowUps: number;
  source: string;
  sourceStats: { closed: number; won: number };
  overallStats: { closed: number; won: number };
}

export interface ScoreResult {
  version: typeof SCORING_VERSION;
  applicable: boolean;
  /** null when not applicable (won/lost) */
  score: number | null;
  rawScore: number | null;
  band: Band | null;
  base: number;
  factors: Factor[];
  nextAction: NextAction | null;
  /** Always present so nobody mistakes the number for a forecast. */
  disclaimer: string;
}

const DISCLAIMER = 'A prioritisation heuristic based on stage, recent activity and follow-ups. It is not a probability of winning.';

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const signed = (n: number): string => (n > 0 ? `+${n}` : `${n}`);
const pct = (num: number, den: number): number => Math.round((num / den) * 100);

export const bandOf = (score: number): Band => (score >= SCORING_CONFIG.high ? 'high' : score >= SCORING_CONFIG.medium ? 'medium' : 'low');

const stageFactor = (i: ScoreInput): Factor => {
  const { openIndex, openCount, label } = i.stage;
  const points = openCount <= 1 ? 0 : Math.round((SCORING_CONFIG.stageMax * clamp(openIndex, 0, openCount - 1)) / (openCount - 1));
  return {
    key: 'stage',
    label: 'Pipeline stage',
    points,
    reason: openCount <= 1 ? `In "${label}", the only open stage.` : `In "${label}" (open stage ${openIndex + 1} of ${openCount}): later stages score higher.`,
  };
};

const recencyFactor = (i: ScoreInput): Factor => {
  const d = Math.max(0, i.daysSinceActivity);
  const hit = SCORING_CONFIG.recency.find(([maxDays]) => d <= maxDays);
  const points = hit ? hit[1] : SCORING_CONFIG.recencyStaleDefault;
  const when = d === 0 ? 'today' : `${plural(d, 'day')} ago`;
  return { key: 'recency', label: 'Recent activity', points, reason: `Last activity ${when}.` };
};

const stalledFactor = (i: ScoreInput): Factor => {
  const d = Math.max(0, i.daysInStage);
  let points = 0;
  if (d >= SCORING_CONFIG.badlyStalledDays) points = SCORING_CONFIG.badlyStalledPenalty;
  else if (d >= SCORING_CONFIG.stalledDays) points = SCORING_CONFIG.stalledPenalty;
  return {
    key: 'stalled',
    label: 'Time in stage',
    points,
    reason: points === 0 ? `${plural(d, 'day')} in "${i.stage.label}", not stalled (penalty starts at ${SCORING_CONFIG.stalledDays}).` : `${plural(d, 'day')} in "${i.stage.label}" without moving.`,
  };
};

const followUpFactor = (i: ScoreInput): Factor => {
  if (i.overdueFollowUps > 0) {
    return { key: 'follow_up', label: 'Follow-up', points: SCORING_CONFIG.followUpOverdue, reason: `${plural(i.overdueFollowUps, 'follow-up')} overdue.` };
  }
  if (i.openFollowUps > 0) {
    return { key: 'follow_up', label: 'Follow-up', points: SCORING_CONFIG.followUpScheduled, reason: `Next step scheduled (${plural(i.openFollowUps, 'open follow-up')}).` };
  }
  return { key: 'follow_up', label: 'Follow-up', points: SCORING_CONFIG.followUpNone, reason: 'No follow-up scheduled.' };
};

const sourceFactor = (i: ScoreInput): Factor => {
  const min = SCORING_CONFIG.minClosedForSource;
  const { sourceStats: s, overallStats: o } = i;
  if (s.closed < min || o.closed < min) {
    return { key: 'source', label: 'Source track record', points: 0, reason: `Not enough closed ${i.source} leads to judge this source (needs ${min}, has ${s.closed}).` };
  }
  const diff = s.won / s.closed - o.won / o.closed;
  const points = clamp(Math.round(diff * SCORING_CONFIG.sourceWeight), -SCORING_CONFIG.sourceCap, SCORING_CONFIG.sourceCap);
  return {
    key: 'source',
    label: 'Source track record',
    points,
    reason: `${i.source} leads won ${pct(s.won, s.closed)}% of ${s.closed} closed deals, against ${pct(o.won, o.closed)}% overall.`,
  };
};

export const nextActionFor = (i: ScoreInput): NextAction => {
  if (i.overdueFollowUps > 0) return { code: 'complete_overdue', text: 'Complete the overdue follow-up.' };
  if (i.openFollowUps === 0) return { code: 'schedule_follow_up', text: 'Schedule a follow-up so there is a next step.' };
  if (i.daysSinceActivity > SCORING_CONFIG.stalledDays) return { code: 'reach_out', text: `No activity for ${i.daysSinceActivity} days: reach out.` };
  if (i.daysInStage >= SCORING_CONFIG.stalledDays) return { code: 'unstick', text: `In this stage for ${i.daysInStage} days: move it forward or close it.` };
  return { code: 'on_track', text: 'On track: a follow-up is scheduled.' };
};

export const scoreLead = (input: ScoreInput): ScoreResult => {
  if (input.stage.kind !== 'open') {
    return {
      version: SCORING_VERSION,
      applicable: false,
      score: null,
      rawScore: null,
      band: null,
      base: SCORING_CONFIG.base,
      factors: [],
      nextAction: null,
      disclaimer: DISCLAIMER,
    };
  }
  const factors = [stageFactor(input), recencyFactor(input), stalledFactor(input), followUpFactor(input), sourceFactor(input)];
  const rawScore = SCORING_CONFIG.base + factors.reduce((n, f) => n + f.points, 0);
  const score = clamp(rawScore, 0, 100);
  return {
    version: SCORING_VERSION,
    applicable: true,
    score,
    rawScore,
    band: bandOf(score),
    base: SCORING_CONFIG.base,
    factors,
    nextAction: nextActionFor(input),
    disclaimer: DISCLAIMER,
  };
};

/** One-line, human-readable explanation, e.g. "Score 85 (high): Pipeline stage +25, Recent activity +20, ...". */
export const explain = (r: ScoreResult): string =>
  !r.applicable || r.score === null
    ? 'Closed leads are not scored.'
    : `Score ${r.score} (${r.band}): base ${r.base}, ${r.factors.map((f) => `${f.label} ${signed(f.points)}`).join(', ')}.`;
