import { Types } from 'mongoose';

/**
 * A believable, entirely invented sales pipeline for demos and screenshots.
 *
 * Pure: given a clock and a seed it returns the same dataset every time (so a demo is repeatable and testable),
 * touches no database, and contains no real people, companies or passwords.
 */

export const DEMO_EMAIL_DOMAIN = 'demo.gigflow.example';
export const demoEmail = (slug: string): string => `${slug}@${DEMO_EMAIL_DOMAIN}`;

export interface DemoUserSpec { key: string; name: string; email: string; role: 'admin' | 'sales' }
export interface DemoLeadSpec {
  key: string;
  name: string;
  email: string;
  /** Logical bucket; the seeder maps it onto the pipeline's real stages. */
  stage: 'new' | 'contacted' | 'qualified' | 'won' | 'lost';
  source: 'Website' | 'Instagram' | 'Referral';
  notes?: string;
  createdBy: string;
  assignedTo?: string;
  createdAt: Date;
  stageEnteredAt: Date;
  /** Intermediate stage moves for the history timeline, oldest first. */
  history: { at: Date; from: string; to: 'new' | 'contacted' | 'qualified' | 'won' | 'lost' }[];
  trashed?: { at: Date; by: string };
}
export interface DemoTaskSpec { lead: string; title: string; dueAt: Date; assignedTo: string; createdBy: string; completedAt?: Date }

export interface DemoDataset { users: DemoUserSpec[]; leads: DemoLeadSpec[]; tasks: DemoTaskSpec[] }

const DAY = 24 * 3600 * 1000;
const HOUR = 3600 * 1000;

/** Small deterministic PRNG (mulberry32): same seed, same numbers. */
export const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const FIRST = ['Aditi', 'Kabir', 'Ishaan', 'Tara', 'Nikhil', 'Sana', 'Yash', 'Pooja', 'Dev', 'Riya', 'Karan', 'Maya', 'Arjun', 'Isha', 'Varun', 'Leela', 'Rohit', 'Naina', 'Sameer', 'Zoya', 'Harsh', 'Tanvi', 'Manav', 'Esha'];
const LAST = ['Verma', 'Bhatt', 'Chopra', 'Menon', 'Reddy', 'Banerjee', 'Malhotra', 'Pillai', 'Saxena', 'Kulkarni', 'Bose', 'Trivedi', 'Ghosh', 'Sethi', 'Iyer', 'Arora', 'Khanna', 'Rastogi'];
const NOTES = [
  'Asked for a quote for the annual plan',
  'Wants a demo for a team of 8',
  'Comparing us with two other tools',
  'Budget approved for next quarter',
  'Came in from the pricing page',
  'Referred by an existing customer',
  'Needs sign-off from finance',
  'Interested in the reporting features',
  'Replied to the welcome email',
  'Asked about data export',
];
const TASKS_OPEN = ['Send pricing proposal', 'Follow up on demo feedback', 'Confirm contract terms', 'Schedule discovery call', 'Share case study', 'Check budget approval', 'Intro call', 'Send revised quote'];
const TASKS_DONE = ['Sent welcome email', 'Intro call done', 'Shared product deck', 'Sent proposal'];

type Stage = DemoLeadSpec['stage'];
const STAGE_PLAN: [Stage, number][] = [['new', 12], ['contacted', 12], ['qualified', 9], ['won', 8], ['lost', 7]];
const SOURCES: DemoLeadSpec['source'][] = ['Website', 'Instagram', 'Referral'];
const ORDER: Stage[] = ['new', 'contacted', 'qualified', 'won'];

export const buildDemoDataset = (now: Date, seed = 20260101): DemoDataset => {
  const rand = rng(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
  const between = (a: number, b: number) => a + rand() * (b - a);
  const at = (msAgo: number) => new Date(now.getTime() - msAgo);

  const users: DemoUserSpec[] = [
    { key: 'admin', name: 'Demo Admin', email: demoEmail('demo.admin'), role: 'admin' },
    { key: 'aarav', name: 'Aarav Kapoor', email: demoEmail('aarav.kapoor'), role: 'sales' },
    { key: 'meera', name: 'Meera Iyer', email: demoEmail('meera.iyer'), role: 'sales' },
    { key: 'rohan', name: 'Rohan Desai', email: demoEmail('rohan.desai'), role: 'sales' },
  ];
  const reps = ['aarav', 'meera', 'rohan'];

  const leads: DemoLeadSpec[] = [];
  const used = new Set<string>();
  let closedIndex = 0;
  for (const [stage, count] of STAGE_PLAN) {
    for (let i = 0; i < count; i++) {
      let name = '';
      for (;;) {
        name = `${pick(FIRST)} ${pick(LAST)}`;
        if (!used.has(name)) break;
      }
      used.add(name);
      const closed = stage === 'won' || stage === 'lost';
      // Closed leads cycle through the sources so each has enough history for the source-quality signal in scoring.
      const source = closed ? SOURCES[closedIndex++ % SOURCES.length] : pick(SOURCES);
      const owner = pick(reps);

      // Open leads are recent; closed ones are older. Some open leads are deliberately stale to give the board something to flag.
      const createdAgo = closed ? between(35, 120) * DAY : between(1, 60) * DAY;
      const sinceStage = closed ? between(2, Math.min(30, createdAgo / DAY - 1)) * DAY : Math.min(createdAgo, (i % 4 === 0 ? between(15, 40) : between(0.2, 12)) * DAY);
      const createdAt = at(createdAgo);
      const stageEnteredAt = at(sinceStage);

      // Walk the pipeline from "new" to the current stage, spreading the moves between creation and now.
      const path: Stage[] = stage === 'lost' ? ['new', 'contacted', ...(i % 2 ? (['qualified'] as Stage[]) : []), 'lost'] : ORDER.slice(0, ORDER.indexOf(stage) + 1);
      const history: DemoLeadSpec['history'] = [];
      for (let s = 1; s < path.length; s++) {
        const frac = s / (path.length - 1);
        const when = s === path.length - 1 ? stageEnteredAt : new Date(createdAt.getTime() + (stageEnteredAt.getTime() - createdAt.getTime()) * frac * 0.9);
        history.push({ at: when, from: path[s - 1], to: path[s] });
      }

      leads.push({
        key: `lead-${leads.length + 1}`,
        name,
        email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.net`,
        stage,
        source,
        notes: rand() < 0.6 ? pick(NOTES) : undefined,
        createdBy: rand() < 0.25 ? 'admin' : owner,
        assignedTo: rand() < 0.85 ? owner : undefined,
        createdAt,
        stageEnteredAt,
        history,
      });
    }
  }

  // Two leads in the trash, so the Trash page and restore flow have something to show.
  for (const l of leads.filter((x) => x.stage === 'new').slice(0, 2)) l.trashed = { at: at(between(1, 4) * DAY), by: l.createdBy };

  const live = leads.filter((l) => !l.trashed);
  const open = live.filter((l) => l.stage !== 'won' && l.stage !== 'lost');
  const tasks: DemoTaskSpec[] = [];
  const addTask = (lead: DemoLeadSpec, title: string, dueAt: Date, completedAt?: Date) => {
    const assignedTo = lead.assignedTo ?? lead.createdBy;
    tasks.push({ lead: lead.key, title, dueAt, assignedTo, createdBy: lead.createdBy, completedAt });
  };
  // Overdue (3), due within hours (3), upcoming over the next days (6): spread over open leads in a fixed order.
  const dueOffsets = [-52, -30, -6, 2, 3, 5, 26, 30, 50, 74, 100, 150].map((h) => h * HOUR);
  dueOffsets.forEach((off, i) => addTask(open[(i * 3) % open.length], TASKS_OPEN[i % TASKS_OPEN.length], new Date(now.getTime() + off)));
  // Completed (4): done on time, some days ago.
  TASKS_DONE.forEach((title, i) => {
    const lead = live[(i * 5 + 1) % live.length];
    addTask(lead, title, at((3 + i * 2) * DAY), at((3 + i * 2) * DAY + 2 * HOUR));
  });

  return { users, leads, tasks };
};

/** Local helper for tests and the seeder: a fresh id per key. */
export const idsFor = (keys: string[]): Map<string, Types.ObjectId> => new Map(keys.map((k) => [k, new Types.ObjectId()]));
