import { trusted } from 'mongoose';
import Lead from '../models/Lead';
import Task from '../models/Task';
import User from '../models/User';
import { IStage } from '../models/Stage';
import { Actor, visibilityFilter, idOf } from '../policies/leadAccess';
import { listStages } from './stages';

/**
 * Analytics are computed from the leads the caller may see (the same
 * visibilityFilter as the list/stats endpoints), so numbers never include
 * leads the person could not open. The computation itself is in pure
 * functions below so it is unit-testable with a fixed clock.
 *
 * Honest scope: these are *current-state* metrics (where leads are now, and
 * how long they have been there). A true cohort funnel ("how many ever
 * reached Qualified") needs stage history; the Activity log has it but it is
 * not used here.
 */
export const ANALYTICS_MAX_LEADS = 20000;
const DAY_MS = 24 * 3600 * 1000;

export interface LeadRow {
  _id: unknown;
  name: string;
  status: string;
  source: string;
  createdBy: unknown;
  assignedTo?: unknown;
  createdAt: Date;
  stageEnteredAt?: Date | null;
}
type StageLite = Pick<IStage, 'key' | 'label' | 'kind' | 'color'>;

export const daysInStage = (lead: Pick<LeadRow, 'createdAt' | 'stageEnteredAt'>, now: Date): number => {
  const since = lead.stageEnteredAt ?? lead.createdAt; // pre-existing leads fall back to creation
  return Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / DAY_MS));
};

const rate = (num: number, den: number): number | null => (den === 0 ? null : Math.round((num / den) * 1000) / 10);

export const AGEING_BUCKETS = [
  { label: '0–7 days', min: 0, max: 7 },
  { label: '8–14 days', min: 8, max: 14 },
  { label: '15–30 days', min: 15, max: 30 },
  { label: '31+ days', min: 31, max: Infinity },
] as const;

export const summarizeLeads = (leads: LeadRow[], stages: StageLite[], now: Date) => {
  const kindOf = new Map(stages.map((s) => [s.key, s.kind]));
  const counts = new Map<string, number>();
  const stageDays = new Map<string, number[]>();
  const sources = new Map<string, { total: number; won: number; lost: number }>();
  const openLeads: { lead: LeadRow; days: number }[] = [];
  let won = 0;
  let lost = 0;
  let open = 0;

  for (const lead of leads) {
    counts.set(lead.status, (counts.get(lead.status) ?? 0) + 1);
    const kind = kindOf.get(lead.status) ?? 'open';
    const src = sources.get(lead.source) ?? { total: 0, won: 0, lost: 0 };
    src.total += 1;
    if (kind === 'won') { won += 1; src.won += 1; }
    else if (kind === 'lost') { lost += 1; src.lost += 1; }
    else {
      open += 1;
      const days = daysInStage(lead, now);
      openLeads.push({ lead, days });
      stageDays.set(lead.status, [...(stageDays.get(lead.status) ?? []), days]);
    }
    sources.set(lead.source, src);
  }

  const avg = (xs: number[]) => (xs.length === 0 ? null : Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10);

  return {
    total: leads.length,
    funnel: stages.map((s) => ({
      key: s.key,
      label: s.label,
      kind: s.kind,
      color: s.color,
      count: counts.get(s.key) ?? 0,
      avgDaysInStage: s.kind === 'open' ? avg(stageDays.get(s.key) ?? []) : null,
    })),
    conversion: {
      won,
      lost,
      open,
      // Of the leads that reached an outcome, the share that were won. null = nothing decided yet.
      winRate: rate(won, won + lost),
      // Of all leads, the share that were won.
      wonShare: rate(won, leads.length),
    },
    bySource: [...sources.entries()]
      .map(([source, v]) => ({ source, ...v, winRate: rate(v.won, v.won + v.lost) }))
      .sort((a, b) => b.total - a.total),
    ageing: {
      buckets: AGEING_BUCKETS.map((b) => ({
        label: b.label,
        count: openLeads.filter((l) => l.days >= b.min && l.days <= b.max).length,
      })),
      stale: [...openLeads]
        .sort((a, b) => b.days - a.days)
        .slice(0, 5)
        .map(({ lead, days }) => ({ _id: String(lead._id), name: lead.name, status: lead.status, daysInStage: days })),
    },
  };
};

export const buildOverview = async (actor: Actor, now = new Date()) => {
  const [stages, found] = await Promise.all([
    listStages(),
    Lead.find(visibilityFilter(actor))
      .select('name status source createdBy assignedTo createdAt stageEnteredAt')
      .limit(ANALYTICS_MAX_LEADS + 1)
      .lean<LeadRow[]>(),
  ]);
  const truncated = found.length > ANALYTICS_MAX_LEADS;
  const leads = truncated ? found.slice(0, ANALYTICS_MAX_LEADS) : found;
  return { ...summarizeLeads(leads, stages, now), truncated, generatedAt: now.toISOString() };
};

/** Per-person results. "Responsible" = the assignee, or the creator if unassigned. */
export const summarizeTeam = (
  leads: LeadRow[],
  stages: StageLite[],
  users: { _id: unknown; name: string; role: string }[],
  overdueByUser: Map<string, number>
) => {
  const kindOf = new Map(stages.map((s) => [s.key, s.kind]));
  const rows = new Map(
    users.map((u) => [String(u._id), { userId: String(u._id), name: u.name, role: u.role, leads: 0, open: 0, won: 0, lost: 0 }])
  );
  for (const lead of leads) {
    const owner = rows.get(idOf(lead.assignedTo) ?? idOf(lead.createdBy) ?? '');
    if (!owner) continue;
    owner.leads += 1;
    const kind = kindOf.get(lead.status) ?? 'open';
    if (kind === 'won') owner.won += 1;
    else if (kind === 'lost') owner.lost += 1;
    else owner.open += 1;
  }
  return [...rows.values()]
    .map((r) => ({ ...r, winRate: rate(r.won, r.won + r.lost), overdueTasks: overdueByUser.get(r.userId) ?? 0 }))
    .sort((a, b) => b.won - a.won || b.leads - a.leads || a.name.localeCompare(b.name));
};

export const buildTeam = async (actor: Actor, now = new Date()) => {
  const [stages, found, users] = await Promise.all([
    listStages(),
    Lead.find(visibilityFilter(actor))
      .select('_id status source createdBy assignedTo createdAt')
      .limit(ANALYTICS_MAX_LEADS + 1)
      .lean<LeadRow[]>(),
    User.find().select('name role').lean(),
  ]);
  const truncated = found.length > ANALYTICS_MAX_LEADS;
  const leads = truncated ? found.slice(0, ANALYTICS_MAX_LEADS) : found;

  // Overdue follow-ups, counting only tasks on live leads.
  const live = new Set(leads.map((l) => String(l._id)));
  const overdue = await Task.find({ completedAt: null, dueAt: trusted({ $lt: now }) }).select('lead assignedTo').lean();
  const overdueByUser = new Map<string, number>();
  for (const t of overdue) {
    if (!live.has(String(t.lead))) continue;
    overdueByUser.set(String(t.assignedTo), (overdueByUser.get(String(t.assignedTo)) ?? 0) + 1);
  }
  return { team: summarizeTeam(leads, stages, users, overdueByUser), truncated, generatedAt: now.toISOString() };
};
