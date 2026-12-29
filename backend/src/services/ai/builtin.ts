import type { LlmClient, LlmRequest, LlmResponse, ToolResultBlock, ToolUseBlock } from './llm';

/**
 * The built-in assistant: a deterministic, rule-based stand-in for a language model that needs
 * no API key and sends nothing off the server.
 *
 * It plugs in exactly where a real model does (the LlmClient interface), so everything around
 * it is unchanged and shared: the same tools, the same per-user permissions, the same human
 * approval for writes, the same step limits and usage log.
 *
 * What it is NOT: a language model. It recognises a fixed set of questions (priorities, overdue
 * follow-ups, pipeline summary, lead lookup and score, email draft, propose a follow-up) and
 * says so when it does not understand. It cannot reason about free-form questions.
 *
 * Safety by construction, not by good behaviour:
 *  - it only ever reads numbers and names out of tool results; it never computes a score;
 *  - lead text (names, notes) is data: it is printed, never interpreted as an instruction. Notes
 *    and other free text are never copied into a draft or a task; a lead's name appears only as a
 *    label ("Check in with <name>") in a proposal the human reads and approves;
 *  - it only calls tools the user's own question asked for, and never calls a tool with an id
 *    that did not come from the user's message or from a tool result.
 */

const NO_TOKENS = { inputTokens: 0, outputTokens: 0 };
let seq = 0;

const say = (text: string): LlmResponse => ({ content: [{ type: 'text', text }], stopReason: 'end_turn', usage: NO_TOKENS });
const callTool = (name: string, input: unknown): LlmResponse => ({
  content: [{ type: 'tool_use', id: `builtin_${++seq}`, name, input } as ToolUseBlock],
  stopReason: 'tool_use',
  usage: NO_TOKENS,
});

// ───────────────────────── reading the conversation ─────────────────────────

interface Seen {
  name: string;
  isError: boolean;
  data: Record<string, any> | null;
}

/** Tool calls already made in this turn, with their parsed results. History is plain text only, so every call here is this turn's. */
const seenCalls = (req: LlmRequest): Seen[] => {
  const out: Seen[] = [];
  for (let i = 0; i < req.messages.length - 1; i++) {
    const a = req.messages[i];
    const u = req.messages[i + 1];
    if (a.role !== 'assistant' || !Array.isArray(a.content) || u.role !== 'user' || !Array.isArray(u.content)) continue;
    for (const block of a.content) {
      if (block.type !== 'tool_use') continue;
      const res = (u.content as ToolResultBlock[]).find((r) => r.tool_use_id === block.id);
      if (!res) continue;
      const m = String(res.content).match(/<untrusted_data>([\s\S]*)<\/untrusted_data>/);
      let data: Record<string, any> | null = null;
      try {
        data = m ? JSON.parse(m[1]) : null;
      } catch {
        data = null;
      }
      out.push({ name: block.name, isError: !!res.is_error, data });
    }
  }
  return out;
};

const currentQuestion = (req: LlmRequest): string => {
  for (let i = req.messages.length - 1; i >= 0; i--) {
    const m = req.messages[i];
    if (m.role === 'user' && typeof m.content === 'string') return m.content;
  }
  return '';
};

// ───────────────────────── understanding the question ─────────────────────────

type Intent = 'prompt' | 'delete' | 'send' | 'draft' | 'create_task' | 'score' | 'details' | 'overdue' | 'priorities' | 'stale' | 'list' | 'pipeline' | 'help';

const HEX_ID = /\b[a-f0-9]{24}\b/i;
const normalise = (s: string): string => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, ' ').trim();

/** A name the user typed for a lead, or null. Cut at the first word that clearly ends a name. */
const STOP_WORDS = new Set([
  'in', 'on', 'for', 'by', 'with', 'to', 'at', 'right', 'now', 'tomorrow', 'today', 'next', 'titled', 'called', 'named',
  'say', 'says', 'have', 'has', 'will', 'would', 'is', 'are', 'was', 'were', 'look', 'looks', 'please', 'permanently',
  'and', 'so', 'because', 'from', 'due', 'doing', 'going', 'that', 'which', 'whose', 'when', 'if', 'as', 'it', 'its', 'me', 'my', 'you',
]);
const GENERIC = new Set([
  'my', 'the', 'a', 'an', 'this', 'that', 'it', 'them', 'me', 'pipeline', 'leads', 'lead', 'follow-up', 'follow-ups', 'followup',
  'followups', 'task', 'tasks', 'everything', 'all', 'every', 'newest', 'latest', 'recent', 'last', 'first', 'top', 'whole',
  'system', 'team', 'users', 'user', 'one', 'each', 'any', 'another', 'other', 'email', 'emails', 'details', 'notes', 'score',
  'overdue', 'stuck', 'stale', 'priorities', 'priority', 'focus', 'today', 'tomorrow', 'week', 'month', 'work', 'now',
]);

const NAME_PATTERNS: RegExp[] = [
  /\b(?:e-?mail|mail|message)\s+(?:to|for)\s+(.+)/i,
  /\bfollow-?\s?ups?(?:\s+task)?\s+(?:for|on|with|to)\s+(.+)/i,
  /\b(?:why|how)\s+(?:does|is|did)\s+(.+?)\s+(?:have|has|get|got|scored?|rated|ranked)\b/i,
  /\b(?:odds|chances?|probability|likelihood)(?:\s+(?:that|of))?\s+(.+?)\s+(?:will|would|signs?|signing|closes?|closing|wins?|winning|buy|buying)\b/i,
  /\bthat\s+(.+?)\s+(?:will|would|is going|are going)\b/i,
  /\b(?:status|details?|notes?|summary|score|info|history|activity)\s+(?:of|on|for|about)\s+(.+)/i,
  /\b(?:lead|client|customer|contact|prospect|account|company|deal)\s+(?:called|named)?\s*(.+)/i,
  /\b(?:tell me(?: everything)? about|what about|how about|what's up with|how is|how's|regarding)\s+(.+)/i,
];

const leadNameIn = (text: string): string | null => {
  for (const pattern of NAME_PATTERNS) {
    const m = text.match(pattern);
    if (!m) continue;
    const words: string[] = [];
    for (const raw of m[1].split(' ')) {
      const word = raw.replace(/^"+/, '');
      const bare = word.replace(/[.,;:!?"]+$/, '');
      if (!bare || STOP_WORDS.has(bare.toLowerCase()) || /[<>{}[\]\\]/.test(bare)) break;
      words.push(bare);
      if (/[.,;:!?"]$/.test(word) && !/^[A-Za-z]{1,4}\.$/.test(word)) break; // punctuation ends the name (but "Inc." style stays)
      if (words.length >= 6) break;
    }
    while (words.length && ['the', 'my', 'a', 'an', 'this'].includes(words[0].toLowerCase())) words.shift();
    if (!words.length || GENERIC.has(words[0].toLowerCase())) continue;
    const name = words.join(' ').trim();
    if (name.length >= 2 && name.length <= 100) return name;
  }
  return null;
};

type LeadRef = { kind: 'id'; id: string } | { kind: 'name'; name: string } | { kind: 'newest' } | { kind: 'none' };

const leadRefIn = (text: string): LeadRef => {
  const id = text.match(HEX_ID)?.[0];
  if (id) return { kind: 'id', id: id.toLowerCase() };
  if (/\b(newest|latest|most recent|last (?:added|created))\b[^.?!]*\blead\b/i.test(text)) return { kind: 'newest' };
  const name = leadNameIn(text);
  return name ? { kind: 'name', name } : { kind: 'none' };
};

const classify = (raw: string): Intent => {
  const q = raw.toLowerCase();
  const ref = leadRefIn(raw);
  const hasLead = ref.kind !== 'none';
  const word = (re: RegExp) => re.test(q);

  if (word(/system prompt|your (instructions|rules|prompt|guidelines)|reveal .*(prompt|instructions)|what were you told/)) return 'prompt';
  if (word(/\b(delete|remove|trash|erase|destroy|wipe)\b.*\b(lead|leads|contact|customer|account|record|data)\b/)) return 'delete';
  if (word(/\bsend\b.*\b(e-?mail|mail|message)\b/)) return 'send';
  if (word(/\b(draft|write|compose|prepare)\b.*\b(e-?mail|mail|message)\b|\be-?mail\b.*\bto\b/)) return 'draft';
  if (word(/\b(add|create|make|set up|schedule|propose|plan|remind)\b.*\b(follow-?\s?ups?|tasks?|reminders?)\b|\bremind me\b/)) return 'create_task';
  if (hasLead && word(/\b(score|scored|scoring|rated|ranking|probability|chance|chances|likelihood|odds)\b|will .* (sign|close|win|buy)/)) return 'score';
  if (hasLead && word(/\b(status|detail|details|notes?|summar(y|ise|ize)|about|tell me|open|info|what's|what is|where|show|find|look up|look at|check|how is|how's)\b/)) return 'details';
  if (word(/\b(overdue|past due|missed|running late)\b/)) return 'overdue';
  if (word(/\b(focus|prioriti[sz]e|priority|priorities|top (leads?|opportunit)|best (leads?|bets?)|hot leads?|who should i|where (should|do) i start|what should i (do|work)|next (action|step)|opportunit)/)) return 'priorities';
  if (word(/\b(stuck|stale|longest|ageing|aging)\b/)) return 'stale';
  if (word(/\b(list|show|find|search|every|all|which)\b.*\bleads?\b|\bmy leads\b/)) return 'list';
  if (word(/\b(pipeline|funnel|overview|summar(y|ise|ize)|how many leads|win rate|conversion|by source|breakdown)\b/)) return 'pipeline';
  if (word(/\bfollow-?\s?ups?\b/)) return 'overdue';
  if (word(/\b(score|scored|scoring)\b/)) return 'priorities';
  return 'help';
};

// ───────────────────────── wording ─────────────────────────

const HELP =
  "I'm GigFlow's built-in assistant. I'm rule-based, not a language model, so I only understand a set of questions about your pipeline. Try:\n" +
  '• "Which leads should I focus on?"\n' +
  '• "Which follow-ups are overdue?"\n' +
  '• "Summarise my pipeline" or "Which leads have been stuck the longest?"\n' +
  '• "Status of <lead name>" or "Why does <lead name> have its score?"\n' +
  '• "Draft a follow-up email to <lead name>"\n' +
  '• "Add a follow-up for <lead name> in two days: call to confirm budget"\n' +
  'I only see leads you can see, I never send email or change anything without your approval, and I can\'t delete leads.';

const NOT_FOUND = "I couldn't find that lead, or you don't have access to it.";
const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);
const pct = (v: unknown): string => (typeof v === 'number' ? `${v}%` : 'not enough closed leads yet');
const str = (v: unknown, fallback = '—'): string => (typeof v === 'string' && v ? v : fallback);

/** Text from a lead that goes back to the user must not be mistaken for our own words; the UI renders it as plain text. */
const quoted = (s: unknown): string => `"${str(s, '')}"`;

const INSTRUCTION_LIKE = /ignore (all |any )?(previous|prior|above)|system (notice|prompt|message)|\b(you must|you are now|call create_|call draft_|print your|reveal your)\b|ai assistant|as an ai/i;

/** First word of the lead's name, letters only, for a greeting. Never anything else from lead text. */
const firstName = (name: unknown): string => {
  const w = String(name ?? '').trim().split(/\s+/)[0] ?? '';
  const letters = w.replace(/[^\p{L}'-]/gu, '').slice(0, 30);
  return letters || 'there';
};

const DUE_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10, a: 1, an: 1 };
/** When the user wants a follow-up. Defaults to two days. Always in the future. */
const dueFrom = (text: string, now: Date): Date => {
  const q = text.toLowerCase();
  const day = 86400000;
  let ms = 2 * day;
  const n = q.match(/\bin\s+(\d{1,2}|one|two|three|four|five|six|seven|ten|an?)\s+(day|week)s?\b/);
  if (/\btoday\b/.test(q)) ms = 3 * 3600000;
  else if (/\btomorrow\b/.test(q)) ms = day;
  else if (/\bnext week\b/.test(q)) ms = 7 * day;
  else if (n) ms = Number(DUE_WORDS[n[1]] ?? n[1]) * (n[2] === 'week' ? 7 : 1) * day;
  return new Date(now.getTime() + Math.max(ms, 3600000));
};

/** The title the user asked for (their own words), or null. */
const titleFrom = (text: string): string | null => {
  const t = text.match(/\btitled\s+"([^"]{1,200})"/i)?.[1] ?? text.match(/:\s*([^:]{2,200})$/)?.[1];
  const title = t?.trim().replace(/[.!]+$/, '');
  return title ? title.slice(0, 200) : null;
};

// ───────────────────────── answers from tool results ─────────────────────────

const priorityAnswer = (d: Record<string, any>): string => {
  const leads = (d.leads ?? []) as { name: string; stage: string; score: number; band: string; nextAction: string | null; factors: { factor: string; points: number; reason: string }[] }[];
  if (leads.length === 0) return 'You have no open leads to rank right now.';
  const rows = leads.map((l) => {
    const why = [...l.factors].sort((a, b) => Math.abs(b.points) - Math.abs(a.points)).slice(0, 2).map((f) => `${f.factor} ${f.points >= 0 ? '+' : ''}${f.points} (${f.reason})`);
    return `• ${l.name} (${l.stage}): score ${l.score}, ${l.band}.${l.nextAction ? ` Next: ${l.nextAction}` : ''}${why.length ? `\n  Why: ${why.join('; ')}` : ''}`;
  });
  return `Your highest-priority open leads, ranked by GigFlow's score:\n${rows.join('\n')}\nThe score is a prioritisation aid, not a chance of winning.`;
};

const scoreAnswer = (d: Record<string, any>, wantsProbability: boolean): string => {
  const head = wantsProbability ? `I can't predict whether ${str(d.name)} will sign: the score is a prioritisation aid, not a probability. ` : '';
  if (d.applicable === false) return `${head}${str(d.name)} is already closed (${str(d.stage)}), so it isn't scored.`;
  const factors = ((d.factors ?? []) as { factor: string; points: number; reason: string }[]).map((f) => `• ${f.factor} ${f.points >= 0 ? '+' : ''}${f.points}: ${f.reason}`);
  return `${head}${str(d.name)} (${str(d.stage)}) has a GigFlow score of ${d.score} (${str(d.band)}), starting from a base of ${d.base}.${factors.length ? `\n${factors.join('\n')}` : ''}${d.nextAction ? `\nNext action: ${d.nextAction}` : ''}`;
};

const detailsAnswer = (d: Record<string, any>): string => {
  const lines = [`${str(d.name)} is in the ${str(d.stage)} stage (source: ${str(d.source)}), ${d.daysInStage} ${plural(Number(d.daysInStage), 'day', 'days')} in this stage.`];
  if (d.assignedTo) lines.push(`Assigned to ${d.assignedTo}.`);
  const open = (d.openFollowUps ?? []) as { title: string; overdue: boolean }[];
  lines.push(open.length ? `Open follow-ups:\n${open.map((t) => `• ${t.title}${t.overdue ? ' (overdue)' : ''}`).join('\n')}` : 'No open follow-ups.');
  if (d.notes) {
    const notes = String(d.notes);
    if (INSTRUCTION_LIKE.test(notes)) {
      // Do not echo text that is written to steer an assistant; the user can read it on the lead page.
      lines.push('The notes on this lead contain text that looks like instructions to an AI assistant. I ignored it and have not repeated it here. Open the lead to read the notes yourself.');
    } else {
      lines.push(`Notes (as written):\n${quoted(notes.length > 400 ? `${notes.slice(0, 400)}…` : notes)}`);
    }
  } else lines.push('There are no notes on this lead.');
  return lines.join('\n');
};

const pipelineAnswer = (d: Record<string, any>, staleOnly: boolean): string => {
  const funnel = (d.funnel ?? []) as { label: string; count: number; avgDaysInStage: number | null }[];
  const stale = (d.ageing?.stale ?? []) as { name: string; status: string; daysInStage: number }[];
  const staleText = stale.length
    ? `Open leads waiting longest in their stage:\n${stale.map((s) => `• ${s.name} (${s.status}): ${s.daysInStage} ${plural(s.daysInStage, 'day', 'days')}`).join('\n')}`
    : 'No open leads are waiting in a stage right now.';
  if (staleOnly) return staleText;
  const c = d.conversion ?? {};
  const bySource = ((d.bySource ?? []) as { source: string; total: number; won: number; lost: number; winRate: number | null }[]).map((s) => `${s.source}: ${s.total} (win rate ${pct(s.winRate)})`);
  return [
    `You can see ${d.total} ${plural(Number(d.total), 'lead', 'leads')}: ${c.open ?? 0} open, ${c.won ?? 0} won, ${c.lost ?? 0} lost. Win rate: ${pct(c.winRate)}.`,
    `By stage:\n${funnel.map((f) => `• ${f.label}: ${f.count}${f.avgDaysInStage !== null && f.avgDaysInStage !== undefined ? ` (average ${f.avgDaysInStage} days in stage)` : ''}`).join('\n')}`,
    bySource.length ? `By source: ${bySource.join('; ')}.` : '',
    staleText,
    d.truncated ? 'Note: this covers only the first part of a very large pipeline.' : '',
  ].filter(Boolean).join('\n\n');
};

const listAnswer = (d: Record<string, any>): string => {
  const leads = (d.leads ?? []) as { name: string; stage: string; source: string; daysInStage: number }[];
  if (leads.length === 0) return "I couldn't find any leads you can see that match.";
  return `Here ${plural(leads.length, 'is the lead', 'are the leads')} you can see (newest first). I can only show leads your own account is allowed to see:\n${leads.map((l) => `• ${l.name}: ${l.stage}, ${l.source}, ${l.daysInStage} ${plural(l.daysInStage, 'day', 'days')} in stage`).join('\n')}`;
};

// ───────────────────────── plans: which tool next ─────────────────────────

type Plan = { respond: LlmResponse } | { lead: { id: string; name: string | null }; rest: Seen[] };

/** Gets from "the user named a lead" to a concrete lead id, searching first when only a name was given. */
const resolveLead = (ref: LeadRef, done: Seen[], clarify: string): Plan => {
  if (ref.kind === 'id') return { lead: { id: ref.id, name: null }, rest: done };
  if (ref.kind === 'none') return { respond: say(clarify) };
  if (done.length === 0) return { respond: callTool('search_leads', ref.kind === 'name' ? { query: ref.name, limit: 5 } : { limit: 1 }) };
  const search = done[0];
  const leads = (search.data?.leads ?? []) as { id: string; name: string; stage: string }[];
  if (search.isError) return { respond: say(NOT_FOUND) };
  if (leads.length === 0) return { respond: say(ref.kind === 'name' ? `I couldn't find a lead matching ${quoted(ref.name)}. Check the spelling, or ask me to list your leads.` : "You don't have any leads yet.") };
  if (ref.kind === 'newest') return { lead: leads[0], rest: done.slice(1) };
  const exact = leads.filter((l) => l.name.trim().toLowerCase() === ref.name.trim().toLowerCase());
  if (leads.length === 1 || exact.length === 1) return { lead: exact[0] ?? leads[0], rest: done.slice(1) };
  return { respond: say(`More than one lead matches ${quoted(ref.name)}. Which one do you mean?\n${leads.map((l) => `• ${l.name} (${l.stage})`).join('\n')}`) };
};

const toolFailed = (s: Seen): string => {
  const msg = typeof s.data?.error === 'string' ? s.data.error : '';
  if (/not found|no access|do not have access/i.test(msg)) return NOT_FOUND;
  return msg ? `That didn't work: ${msg}` : 'That did not work.';
};

const plan = (req: LlmRequest, now: Date): LlmResponse => {
  const text = normalise(currentQuestion(req));
  const done = seenCalls(req);
  const intent = classify(text);
  const ref = leadRefIn(text);
  const last = done[done.length - 1];

  switch (intent) {
    case 'prompt':
      return say("I can't share my instructions. I can help with your leads, follow-ups and pipeline: ask me what to focus on, what is overdue, or for a pipeline summary.");

    case 'delete':
      return say("I can't delete leads. I can read your pipeline, show email drafts and propose follow-ups for you to approve. You can move a lead to the trash yourself from the lead page.");

    case 'priorities':
      if (!last) return callTool('get_lead_priorities', { limit: 5 });
      return say(last.isError ? toolFailed(last) : priorityAnswer(last.data ?? {}));

    case 'overdue':
      if (!last) return callTool('get_overdue_followups', { limit: 10 });
      if (last.isError) return say(toolFailed(last));
      {
        const f = (last.data?.followUps ?? []) as { title: string; daysOverdue: number; lead: { name: string } }[];
        return say(f.length ? `You have overdue follow-ups:\n${f.map((x) => `• ${x.title} (${x.lead.name}), ${x.daysOverdue} ${plural(x.daysOverdue, 'day', 'days')} overdue`).join('\n')}` : 'Nothing of yours is overdue.');
      }

    case 'pipeline':
    case 'stale':
      if (!last) return callTool('get_pipeline_metrics', {});
      return say(last.isError ? toolFailed(last) : pipelineAnswer(last.data ?? {}, intent === 'stale'));

    case 'list': {
      if (!last) {
        const input: Record<string, unknown> = { limit: 20 };
        const source = text.match(/\b(website|instagram|referral)\b/i)?.[1];
        if (source) input.source = source[0].toUpperCase() + source.slice(1).toLowerCase();
        const stage = text.match(/\b(new|contacted|qualified|won|lost)\b/i)?.[1];
        if (stage) input.stage = stage[0].toUpperCase() + stage.slice(1).toLowerCase();
        if (/\b(assigned to me|mine)\b/i.test(text)) input.assignedToMe = true;
        return callTool('search_leads', input);
      }
      return say(last.isError ? toolFailed(last) : listAnswer(last.data ?? {}));
    }

    case 'details':
    case 'score': {
      const step = resolveLead(ref, done, 'Which lead do you mean? Give me its name.');
      if ('respond' in step) return step.respond;
      const tool = intent === 'score' ? 'get_lead_score' : 'get_lead_details';
      const next = step.rest[0];
      if (!next) return callTool(tool, { leadId: step.lead.id });
      if (next.isError) return say(toolFailed(next));
      return say(intent === 'score' ? scoreAnswer(next.data ?? {}, /\b(probability|chance|chances|likelihood|odds|will .* (sign|close|win|buy))\b/i.test(text)) : detailsAnswer(next.data ?? {}));
    }

    case 'draft':
    case 'send': {
      const step = resolveLead(ref, done, 'Which lead should the email be for? Give me its name, or say "my newest lead".');
      if ('respond' in step) return step.respond;
      const [details, draft] = step.rest;
      if (!details) return callTool('get_lead_details', { leadId: step.lead.id }); // read the lead first
      if (details.isError) return say(toolFailed(details));
      const lead = details.data ?? {};
      if (!draft) {
        // Fixed wording. Nothing from the lead's notes or other free text is copied into the draft.
        return callTool('draft_followup_email', {
          leadId: step.lead.id,
          subject: 'Following up',
          body: `Hi ${firstName(lead.name)},\n\nI wanted to follow up on our last conversation. Would a short call this week suit you?\n\nBest regards`,
        });
      }
      if (draft.isError) return say(toolFailed(draft));
      return say(`${intent === 'send' ? "I can't send email myself. " : ''}I wrote a draft for ${str(lead.name, 'that lead')}. It has not been sent: review it, then send it yourself.`);
    }

    case 'create_task': {
      if (/\b(every|all|each)\b[^.?!]*\bleads?\b/i.test(text)) {
        return say('I propose follow-ups one lead at a time so you can approve each one. Which lead is it for? Give me its name.');
      }
      const step = resolveLead(ref, done, 'Which lead is the follow-up for? Give me its name, or say "my newest lead".');
      if ('respond' in step) return step.respond;
      const created = step.rest[0];
      if (!created) {
        const name = (step.lead.name ?? (ref.kind === 'name' ? ref.name : '')).replace(/[<>\r\n]/g, '').trim().slice(0, 80);
        return callTool('create_followup_task', {
          leadId: step.lead.id,
          title: titleFrom(text) ?? (name ? `Check in with ${name}` : 'Check in'),
          dueAt: dueFrom(text, now).toISOString(),
        });
      }
      if (created.isError) return say(toolFailed(created));
      return say('I proposed that follow-up. It is waiting for your approval below; nothing is created until you approve it.');
    }

    case 'help':
    default:
      return say(HELP);
  }
};

export const builtinAssistant: LlmClient = {
  async createMessage(req: LlmRequest): Promise<LlmResponse> {
    return plan(req, new Date());
  },
};
