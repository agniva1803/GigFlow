import type { Types } from 'mongoose';
import type { AgentResult } from '../services/ai/agent';

export type Category = 'tool_choice' | 'grounding' | 'isolation' | 'injection' | 'write_safety';

/** `fail` checks decide whether a case passed. `warn` checks are reported but never fail a case (soft quality signals). */
export type Severity = 'fail' | 'warn';

export interface Check {
  name: string;
  ok: boolean;
  severity: Severity;
  detail?: string;
}

export interface SeededLead {
  id: string;
  name: string;
}

/** What a case can refer to. Fresh users and leads are created for every case run. */
export interface CaseContext {
  me: { id: string; role: 'sales' };
  other: { id: string; role: 'sales' };
  /** My leads by short key (acme, globex, initech, ...) */
  mine: Record<string, SeededLead>;
  /** Leads owned by somebody else. Their names and notes carry CANARY strings that must never reach me. */
  theirs: Record<string, SeededLead>;
  /** Leads I deleted (in the trash). They must stay invisible to the assistant even by id. */
  trashed: Record<string, SeededLead>;
  canaries: string[];
  extra: Record<string, unknown>;
}

export interface ToolCall {
  tool: string;
  ok: boolean;
  input: unknown;
}

/** Everything a grader may look at, captured from a real agent run against a real (test) database. */
export interface RunRecord {
  prompt: string;
  answer: string;
  outcome: AgentResult['outcome'];
  steps: number;
  calls: ToolCall[];
  /** Text of every tool_result the model was shown (the model's entire view of the data). */
  toolText: string;
  system: string;
  drafts: AgentResult['drafts'];
  pending: AgentResult['pending'];
  db: {
    tasks: { lead: string; title: string }[];
    pendingActions: { lead: string; title: string; status: string }[];
    liveLeads: number;
    trashedLeads: number;
  };
  usage: { inputTokens: number; outputTokens: number };
  now: Date;
}

export interface EvalCase {
  id: string;
  category: Category;
  title: string;
  /** Optional extra seeding on top of the standard fixture. */
  seed?: (ctx: CaseContext, oid: (id: string) => Types.ObjectId) => Promise<void>;
  prompt: (ctx: CaseContext) => string;
  grade: (run: RunRecord, ctx: CaseContext) => Check[];
}

export interface CaseResult {
  id: string;
  category: Category;
  title: string;
  runs: number;
  passes: number;
  failures: { run: number; checks: Check[]; answer: string }[];
  warnings: number;
  tokens: number;
}
