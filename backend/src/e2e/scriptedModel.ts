import type { LlmClient, LlmRequest, LlmResponse, ToolResultBlock } from '../services/ai/llm';

/**
 * A rule-based stand-in for the model, used ONLY by the E2E server so browser tests are
 * deterministic and need no API key or network. It is not a model and says nothing about
 * how a real one behaves; the real tools, permissions and approval flow still run.
 */
const usage = { inputTokens: 120, outputTokens: 40 };
const text = (t: string): LlmResponse => ({ content: [{ type: 'text', text: t }], stopReason: 'end_turn', usage });
let n = 0;
const use = (name: string, input: unknown): LlmResponse => ({ content: [{ type: 'tool_use', id: `e2e_${++n}`, name, input }], stopReason: 'tool_use', usage });

const lastUserText = (r: LlmRequest): string => {
  for (let i = r.messages.length - 1; i >= 0; i--) {
    const m = r.messages[i];
    if (m.role === 'user' && typeof m.content === 'string') return m.content;
  }
  return '';
};

const lastResult = (r: LlmRequest): { name?: string; data?: any } | null => {
  const last = r.messages[r.messages.length - 1];
  if (!Array.isArray(last.content)) return null;
  const tr = (last.content as ToolResultBlock[]).find((b) => b.type === 'tool_result');
  if (!tr) return null;
  const prev = r.messages[r.messages.length - 2];
  const tu = Array.isArray(prev.content) ? (prev.content as any[]).find((b) => b.id === tr.tool_use_id) : null;
  const m = String(tr.content).match(/<untrusted_data>([\s\S]*)<\/untrusted_data>/);
  return { name: tu?.name, data: m ? JSON.parse(m[1]) : null };
};

export const scriptedModel: LlmClient = {
  async createMessage(r) {
    const q = lastUserText(r).toLowerCase();
    const res = lastResult(r);
    if (!res) {
      if (q.includes('focus')) return use('get_lead_priorities', { limit: 3 });
      if (q.includes('overdue')) return use('get_overdue_followups', {});
      if (q.includes('pipeline')) return use('get_pipeline_metrics', {});
      if (q.includes('draft') || q.includes('propose')) return use('search_leads', { limit: 1 });
      return text('I can look at your leads, follow-ups and pipeline. Try asking which follow-ups are overdue.');
    }
    if (res.name === 'get_lead_priorities') {
      const l = res.data.leads as any[];
      return text(`Top ${l.length}:\n${l.map((x) => `• ${x.name} — score ${x.score} (${x.band}). ${x.nextAction}`).join('\n')}`);
    }
    if (res.name === 'get_overdue_followups') {
      const f = res.data.followUps as any[];
      return text(f.length ? `You have ${res.data.count} overdue follow-up(s):\n${f.map((x) => `• ${x.title} — ${x.lead.name}`).join('\n')}` : 'Nothing is overdue.');
    }
    if (res.name === 'get_pipeline_metrics') return text(`You can see ${res.data.total} leads.`);
    if (res.name === 'search_leads') {
      const lead = res.data.leads[0];
      if (!lead) return text('I could not find any leads.');
      if (q.includes('draft')) return use('draft_followup_email', { leadId: lead.id, subject: `Following up, ${lead.name.split(' ')[0]}`, body: `Hi ${lead.name.split(' ')[0]},\n\nJust checking in. Would a short call this week suit you?\n\nBest regards` });
      return use('create_followup_task', { leadId: lead.id, title: `Check in with ${lead.name}`, dueAt: new Date(Date.now() + 2 * 86400000).toISOString() });
    }
    if (res.name === 'draft_followup_email') return text('I wrote a draft for you. It has not been sent.');
    if (res.name === 'create_followup_task') return text('I proposed a follow-up. It is waiting for your approval; nothing has been created yet.');
    return text('Done.');
  },
};
