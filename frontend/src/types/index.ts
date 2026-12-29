/** A stage key. Stages are configurable (see Stage), so this is a string, not a union. */
export type LeadStatus = string;
export type LeadSource = 'Website' | 'Instagram' | 'Referral';
export type UserRole = 'admin' | 'sales';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface Lead {
  _id: string;
  name: string;
  email: string;
  status: LeadStatus;
  source: LeadSource;
  notes?: string;
  createdBy: { _id: string; name: string; email: string } | string;
  assignedTo?: { _id: string; name: string; email: string } | string | null;
  /** When the lead entered its current stage; absent on leads that predate the stage clock. */
  stageEnteredAt?: string;
  /** Set while the lead is in the trash (soft delete). */
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data?: T;
  errors?: unknown[];
  pagination?: PaginationMeta;
}

export interface AuthResponse {
  user: User;
  token: string;
}

export interface LeadFilters {
  page: number;
  limit: number;
  status?: LeadStatus | '';
  source?: LeadSource | '';
  search?: string;
  sort: 'latest' | 'oldest';
}

export interface LeadStats {
  total: number;
  byStatus: Record<string, number>;
  bySource: Record<LeadSource, number>;
}

/** A person a lead can be assigned to (GET /api/users). */
export interface Assignee {
  _id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface CreateLeadData {
  name: string;
  email: string;
  status: LeadStatus;
  source: LeadSource;
  notes?: string;
  /** User id to assign to, or null to unassign. Omit to leave unchanged. */
  assignedTo?: string | null;
}

export type UpdateLeadData = Partial<CreateLeadData>;

export type ActivityAction = 'created' | 'status_changed' | 'assigned' | 'updated' | 'deleted' | 'restored' | 'note_added' | 'task_added' | 'task_completed';

export interface Activity {
  _id: string;
  lead: string;
  actor: { _id: string; name: string; email: string; role: UserRole } | string;
  action: ActivityAction;
  field?: string;
  fromValue?: string;
  toValue?: string;
  message: string;
  createdAt: string;
}

export interface BulkImportRow {
  name: string;
  email: string;
  status?: LeadStatus;
  source: LeadSource;
  notes?: string;
}

export interface BulkImportResultError {
  row: number;
  name?: string;
  email?: string;
  error: string;
}

export interface BulkImportResult {
  createdCount: number;
  errorCount: number;
  errors: BulkImportResultError[];
}

export type StageColor = 'slate' | 'blue' | 'amber' | 'green' | 'purple' | 'red' | 'teal' | 'pink';
export type StageKind = 'open' | 'won' | 'lost';

export interface Stage {
  _id: string;
  key: string;
  label: string;
  order: number;
  color: StageColor;
  kind: StageKind;
}

export interface TaskLeadRef {
  _id: string;
  name: string;
  status: string;
  deletedAt?: string | null;
}

export interface UserRef {
  _id: string;
  name: string;
  email?: string;
}

export interface Task {
  _id: string;
  lead: TaskLeadRef | string;
  title: string;
  notes?: string;
  dueAt: string;
  assignedTo: UserRef | string;
  createdBy: UserRef | string;
  completedAt?: string | null;
  createdAt: string;
}

export type TaskState = 'open' | 'overdue' | 'today' | 'upcoming' | 'done' | 'all';

export interface TaskSummary {
  open: number;
  overdue: number;
  dueToday: number;
  upcoming: number;
}

export interface FunnelRow {
  key: string;
  label: string;
  kind: StageKind;
  color: StageColor;
  count: number;
  avgDaysInStage: number | null;
}

export interface AnalyticsOverview {
  total: number;
  funnel: FunnelRow[];
  conversion: { won: number; lost: number; open: number; winRate: number | null; wonShare: number | null };
  bySource: { source: string; total: number; won: number; lost: number; winRate: number | null }[];
  ageing: {
    buckets: { label: string; count: number }[];
    stale: { _id: string; name: string; status: string; daysInStage: number }[];
  };
  truncated: boolean;
  generatedAt: string;
}

export interface TeamRow {
  userId: string;
  name: string;
  role: UserRole;
  leads: number;
  open: number;
  won: number;
  lost: number;
  winRate: number | null;
  overdueTasks: number;
}

export interface TeamAnalytics {
  team: TeamRow[];
  truncated: boolean;
  generatedAt: string;
}

// ── AI Copilot ──────────────────────────────────────────────
export interface AiStatus {
  enabled: boolean;
  /** 'builtin' = the rule-based assistant on the server (no outside AI); 'anthropic' = a real model; 'none' = off. */
  provider: 'anthropic' | 'builtin' | 'none';
  model: string | null;
  dailyTokenLimit: number;
  tokensUsedToday: number;
}

export interface AiTraceEntry {
  tool: string;
  ok: boolean;
  ms: number;
}

export interface AiEmailDraft {
  leadId: string;
  to: string;
  subject: string;
  body: string;
  sent: false;
}

export interface AiProposal {
  id: string;
  tool: string;
  summary: string;
  expiresAt: string;
}

export type AiOutcome = 'ok' | 'max_steps' | 'timeout' | 'error' | 'max_tokens';

export interface AiChatResult {
  answer: string;
  outcome: AiOutcome;
  trace: AiTraceEntry[];
  drafts: AiEmailDraft[];
  pendingActions: AiProposal[];
  usage: { inputTokens: number; outputTokens: number; costUsd?: number };
}

export interface AiPendingAction {
  _id: string;
  tool: string;
  summary: string;
  expiresAt: string;
  createdAt: string;
}

export interface AiHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

// ── Lead scoring ────────────────────────────────────────────
export type ScoreBand = 'high' | 'medium' | 'low';
export interface ScoreFactor {
  key: 'stage' | 'recency' | 'stalled' | 'follow_up' | 'source';
  label: string;
  points: number;
  reason: string;
}
export interface ScoreResult {
  version: string;
  applicable: boolean;
  score: number | null;
  rawScore: number | null;
  band: ScoreBand | null;
  base: number;
  factors: ScoreFactor[];
  nextAction: { code: string; text: string } | null;
  disclaimer: string;
}
export interface ScoredLead {
  id: string;
  name: string;
  stage: string;
  source: string;
  daysInStage: number;
  result: ScoreResult;
}
export interface PrioritiesResponse {
  leads: ScoredLead[];
  scoredCount: number;
  truncated: boolean;
  generatedAt: string;
}
