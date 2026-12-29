import { scoreLead, bandOf, explain, nextActionFor, SCORING_CONFIG, ScoreInput } from '../services/scoring';

const base = (over: Partial<ScoreInput> = {}): ScoreInput => ({
  stage: { kind: 'open', label: 'Contacted', openIndex: 1, openCount: 3 },
  daysInStage: 2,
  daysSinceActivity: 1,
  openFollowUps: 1,
  overdueFollowUps: 0,
  source: 'Referral',
  sourceStats: { closed: 0, won: 0 },
  overallStats: { closed: 0, won: 0 },
  ...over,
});
const pts = (r: ReturnType<typeof scoreLead>, key: string) => r.factors.find((f) => f.key === key)?.points;

describe('scoreLead: worked examples (expected values computed by hand, not by the code)', () => {
  it('a recent, late-stage lead with a scheduled follow-up: 40+25+20+0+10+0 = 95 (high)', () => {
    const r = scoreLead(base({ stage: { kind: 'open', label: 'Qualified', openIndex: 2, openCount: 3 } }));
    expect(r.rawScore).toBe(95);
    expect(r.score).toBe(95);
    expect(r.band).toBe('high');
    expect(r.nextAction?.code).toBe('on_track');
  });

  it('a stale, stalled lead in the first stage with nothing scheduled: 40+0-15-15-5+0 = 5 (low)', () => {
    const r = scoreLead(base({ stage: { kind: 'open', label: 'New', openIndex: 0, openCount: 3 }, daysSinceActivity: 40, daysInStage: 40, openFollowUps: 0 }));
    expect(r.rawScore).toBe(5);
    expect(r.band).toBe('low');
    expect(r.nextAction?.code).toBe('schedule_follow_up');
  });

  it('mid pipeline with an overdue follow-up and a good source: 40+13+12-8-10+6 = 53 (medium)', () => {
    const r = scoreLead(base({ daysSinceActivity: 5, daysInStage: 15, openFollowUps: 1, overdueFollowUps: 1, sourceStats: { closed: 10, won: 6 }, overallStats: { closed: 20, won: 8 } }));
    expect(r.factors.map((f) => f.points)).toEqual([13, 12, -8, -10, 6]);
    expect(r.rawScore).toBe(53);
    expect(r.band).toBe('medium');
    expect(r.nextAction?.code).toBe('complete_overdue');
  });

  it('clamps at 100 and keeps the unclamped total visible: raw 105', () => {
    const r = scoreLead(base({ stage: { kind: 'open', label: 'Qualified', openIndex: 2, openCount: 3 }, daysSinceActivity: 0, sourceStats: { closed: 10, won: 10 }, overallStats: { closed: 50, won: 10 } }));
    expect(pts(r, 'source')).toBe(10); // 0.8 * 30 = 24, capped at +10
    expect(r.rawScore).toBe(105);
    expect(r.score).toBe(100);
  });

  it('clamps at 0: raw -10', () => {
    const r = scoreLead(base({ stage: { kind: 'open', label: 'New', openIndex: 0, openCount: 3 }, daysSinceActivity: 100, daysInStage: 100, overdueFollowUps: 1, sourceStats: { closed: 10, won: 0 }, overallStats: { closed: 20, won: 10 } }));
    expect(pts(r, 'source')).toBe(-10);
    expect(r.rawScore).toBe(-10);
    expect(r.score).toBe(0);
  });

  it.each(['won', 'lost'] as const)('a %s lead is not scored', (kind) => {
    const r = scoreLead(base({ stage: { kind, label: 'X', openIndex: 0, openCount: 3 } }));
    expect(r).toMatchObject({ applicable: false, score: null, rawScore: null, band: null, nextAction: null, factors: [] });
    expect(explain(r)).toMatch(/not scored/i);
  });

  it('always carries the not-a-forecast disclaimer', () => {
    expect(scoreLead(base()).disclaimer).toMatch(/not a probability/i);
  });
});

describe('scoreLead: boundaries', () => {
  it.each([
    [0, 20], [3, 20], [4, 12], [7, 12], [8, 4], [14, 4], [15, -5], [30, -5], [31, -15], [400, -15],
  ])('recency: %i days since activity -> %i', (d, p) => {
    expect(pts(scoreLead(base({ daysSinceActivity: d })), 'recency')).toBe(p);
  });

  it.each([[0, 0], [13, 0], [14, -8], [29, -8], [30, -15], [90, -15]])('stalled: %i days in stage -> %i', (d, p) => {
    expect(pts(scoreLead(base({ daysInStage: d })), 'stalled')).toBe(p);
  });

  it.each([[0, 0, 0, -5], [1, 0, 0, 10], [2, 1, 0, -10], [1, 1, 0, -10]])('follow-up: %i open, %i overdue -> %i', (open, overdue, _x, p) => {
    expect(pts(scoreLead(base({ openFollowUps: open, overdueFollowUps: overdue })), 'follow_up')).toBe(p);
  });

  it.each([[0, 3, 0], [1, 3, 13], [2, 3, 25], [0, 2, 0], [1, 2, 25], [0, 1, 0]])('stage: index %i of %i open -> %i', (idx, n, p) => {
    expect(pts(scoreLead(base({ stage: { kind: 'open', label: 'S', openIndex: idx, openCount: n } })), 'stage')).toBe(p);
  });

  it.each([[69, 'medium'], [70, 'high'], [44, 'low'], [45, 'medium'], [0, 'low'], [100, 'high']] as const)('band of %i is %s', (s, b) => {
    expect(bandOf(s)).toBe(b);
  });

  it('source is not judged until both the source and the whole pipeline have enough closed leads', () => {
    const min = SCORING_CONFIG.minClosedForSource;
    expect(pts(scoreLead(base({ sourceStats: { closed: min - 1, won: min - 1 }, overallStats: { closed: 50, won: 10 } })), 'source')).toBe(0);
    expect(pts(scoreLead(base({ sourceStats: { closed: 50, won: 50 }, overallStats: { closed: min - 1, won: 0 } })), 'source')).toBe(0);
    const judged = scoreLead(base({ sourceStats: { closed: min, won: min }, overallStats: { closed: 10, won: 5 } }));
    expect(pts(judged, 'source')).toBe(10);
    expect(judged.factors.find((f) => f.key === 'source')?.reason).toMatch(/100% of 5 closed deals, against 50% overall/);
  });
});

describe('nextActionFor priority', () => {
  it('overdue beats everything, then no follow-up, then silence, then stuck', () => {
    expect(nextActionFor(base({ overdueFollowUps: 1, openFollowUps: 1, daysSinceActivity: 99 })).code).toBe('complete_overdue');
    expect(nextActionFor(base({ openFollowUps: 0, daysSinceActivity: 99 })).code).toBe('schedule_follow_up');
    expect(nextActionFor(base({ daysSinceActivity: 15 })).code).toBe('reach_out');
    expect(nextActionFor(base({ daysSinceActivity: 1, daysInStage: 14 })).code).toBe('unstick');
    expect(nextActionFor(base()).code).toBe('on_track');
  });
});

/** Small deterministic PRNG so the property tests are reproducible. */
const rng = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);

describe('scoreLead: invariants over 3000 pseudo-random inputs', () => {
  const r = rng(42);
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const random = (): ScoreInput => {
    const openCount = int(1, 6);
    const closedS = int(0, 30);
    const closedO = closedS + int(0, 60);
    return {
      stage: { kind: 'open', label: 'S', openIndex: int(0, openCount - 1), openCount },
      daysInStage: int(0, 120),
      daysSinceActivity: int(0, 120),
      openFollowUps: int(0, 3),
      overdueFollowUps: int(0, 2),
      source: 'Website',
      sourceStats: { closed: closedS, won: int(0, closedS) },
      overallStats: { closed: closedO, won: int(0, closedO) },
    };
  };
  const inputs = Array.from({ length: 3000 }, random);

  it('score is an integer in 0..100, and the explanation adds up exactly', () => {
    for (const i of inputs) {
      const res = scoreLead(Object.freeze(i) as ScoreInput);
      expect(Number.isInteger(res.score)).toBe(true);
      expect(res.score).toBeGreaterThanOrEqual(0);
      expect(res.score).toBeLessThanOrEqual(100);
      expect(res.rawScore).toBe(res.base + res.factors.reduce((n, f) => n + f.points, 0));
      expect(res.score).toBe(Math.min(100, Math.max(0, res.rawScore as number)));
      expect(res.factors.map((f) => f.key)).toEqual(['stage', 'recency', 'stalled', 'follow_up', 'source']);
      expect(res.band).toBe(bandOf(res.score as number));
    }
  });

  it('is deterministic and does not mutate its input', () => {
    for (const i of inputs.slice(0, 300)) {
      const copy = JSON.stringify(i);
      expect(scoreLead(i)).toEqual(scoreLead(i));
      expect(JSON.stringify(i)).toBe(copy);
    }
  });

  it('more recent activity never lowers the score', () => {
    for (const i of inputs) {
      const fresher = scoreLead({ ...i, daysSinceActivity: Math.max(0, i.daysSinceActivity - 5) });
      expect(fresher.rawScore as number).toBeGreaterThanOrEqual(scoreLead(i).rawScore as number);
    }
  });

  it('more days stuck in a stage never raises the score', () => {
    for (const i of inputs) {
      expect(scoreLead({ ...i, daysInStage: i.daysInStage + 10 }).rawScore as number).toBeLessThanOrEqual(scoreLead(i).rawScore as number);
    }
  });

  it('a later stage never lowers the score', () => {
    for (const i of inputs.filter((x) => x.stage.openIndex < x.stage.openCount - 1)) {
      const later = { ...i, stage: { ...i.stage, openIndex: i.stage.openIndex + 1 } };
      expect(scoreLead(later).rawScore as number).toBeGreaterThanOrEqual(scoreLead(i).rawScore as number);
    }
  });

  it('a scheduled follow-up beats none, and none beats an overdue one', () => {
    for (const i of inputs) {
      const scheduled = scoreLead({ ...i, openFollowUps: 1, overdueFollowUps: 0 }).rawScore as number;
      const none = scoreLead({ ...i, openFollowUps: 0, overdueFollowUps: 0 }).rawScore as number;
      const overdue = scoreLead({ ...i, openFollowUps: 1, overdueFollowUps: 1 }).rawScore as number;
      expect(scheduled).toBeGreaterThan(none);
      expect(none).toBeGreaterThan(overdue);
    }
  });

  it('every factor carries a non-empty reason', () => {
    for (const i of inputs.slice(0, 500)) for (const f of scoreLead(i).factors) expect(f.reason.length).toBeGreaterThan(5);
  });
});

describe('explain', () => {
  it('lists every factor with its points', () => {
    const text = explain(scoreLead(base()));
    expect(text).toMatch(/^Score \d+ \((high|medium|low)\): base 40, Pipeline stage \+13, Recent activity \+20, Time in stage 0, Follow-up \+10, Source track record 0\.$/);
  });
});
