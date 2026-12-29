import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Sparkles, SendHorizonal, AlertTriangle, Check, X, Loader2, Info } from 'lucide-react';
import { aiApi } from '../api/ai';
import { buildHistory, errorText, type ChatTurn } from '../lib/aiHistory';
import { toolLabel } from '../lib/aiToolLabels';
import { ProposalCard } from '../components/copilot/ProposalCard';
import { EmailDraftCard } from '../components/copilot/EmailDraftCard';
import { Button } from '../components/ui/Button';
import type { AiChatResult, AiPendingAction } from '../types';

const SUGGESTIONS = [
  'Which follow-ups are overdue?',
  'Summarise my pipeline',
  'Which leads have been stuck in a stage the longest?',
  'Draft a follow-up email to my newest lead',
];

type Turn = ChatTurn & { result?: AiChatResult; error?: string };

export const CopilotPage = () => {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  // Proposals found on the server that this session did not create (e.g. after a reload). Kept once seen,
  // so a card stays on screen to confirm what happened after you decide it.
  const [recoveredSeen, setRecoveredSeen] = useState<Record<string, AiPendingAction>>({});
  const bottomRef = useRef<HTMLDivElement>(null);

  const status = useQuery({ queryKey: ['ai-status'], queryFn: aiApi.status, refetchOnWindowFocus: false });
  const enabled = status.data?.data?.enabled === true;
  const pending = useQuery({ queryKey: ['ai-pending'], queryFn: aiApi.pending, enabled });

  const chat = useMutation({
    mutationFn: ({ message, history }: { message: string; history: ReturnType<typeof buildHistory> }) => aiApi.chat(message, history),
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns, chat.isPending]);

  const shownInline = useMemo(() => new Set(turns.flatMap((t) => t.result?.pendingActions.map((p) => p.id) ?? [])), [turns]);
  const incoming = (pending.data?.data ?? []).filter((p) => !shownInline.has(p._id) && !(p._id in recoveredSeen));
  if (incoming.length > 0) setRecoveredSeen((s) => ({ ...s, ...Object.fromEntries(incoming.map((p) => [p._id, p])) }));
  const recovered = Object.values(recoveredSeen).filter((p) => !shownInline.has(p._id));

  const send = (text: string) => {
    const message = text.trim();
    if (!message || chat.isPending) return;
    const id = crypto.randomUUID();
    const history = buildHistory(turns);
    setTurns((t) => [...t, { id, question: message }]);
    setInput('');
    chat.mutate(
      { message, history },
      {
        onSuccess: (res) => {
          const result = res.data;
          setTurns((t) => t.map((x) => (x.id === id ? { ...x, answer: result?.answer ?? '', result } : x)));
          status.refetch();
          pending.refetch();
        },
        onError: (e) => setTurns((t) => t.map((x) => (x.id === id ? { ...x, failed: true, error: errorText(e) } : x))),
      }
    );
  };

  const builtin = status.data?.data?.provider === 'builtin';
  const used = status.data?.data?.tokensUsedToday ?? 0;
  const limit = status.data?.data?.dailyTokenLimit ?? 0;
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;

  return (
    <div className="flex flex-col h-[calc(100vh-7.5rem)] lg:h-[calc(100vh-6rem)] max-w-3xl mx-auto w-full">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h1 className="text-2xl font-display font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
            <Sparkles className="w-5 h-5 text-brand-500" /> AI Copilot
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Ask about your pipeline. It only sees what you can see, and asks before it changes anything.
          </p>
          {enabled && builtin && (
            <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-full" style={{ backgroundColor: 'var(--bg-tertiary)', color: 'var(--text-secondary)' }} data-testid="copilot-provider">
              <Info className="w-3 h-3" /> Built-in assistant · runs on this server, no outside AI
            </p>
          )}
        </div>
        {enabled && !builtin && limit > 0 && (
          <div className="text-right shrink-0" title="Rolling 24-hour token budget">
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Daily usage</p>
            <div className="w-24 h-1.5 rounded-full mt-1 overflow-hidden" style={{ backgroundColor: 'var(--bg-tertiary)' }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Daily AI usage">
              <div className={`h-full ${pct >= 90 ? 'bg-red-500' : 'bg-brand-500'}`} style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}
      </div>

      {status.isLoading && <div className="flex-1 flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--text-muted)' }} /></div>}

      {status.isError && (
        <div className="rounded-xl border p-4 text-sm flex gap-2" style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }} role="alert">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-500" /> Could not check whether the Copilot is available. Refresh to try again.
        </div>
      )}

      {status.data && !enabled && (
        <div className="rounded-2xl border p-6" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-secondary)' }} data-testid="copilot-disabled">
          <div className="flex items-center gap-2 font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>
            <Info className="w-4 h-4 text-brand-500" /> The Copilot is switched off on this server
          </div>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            The built-in assistant has been turned off (<code>AI_BUILTIN=false</code>) and no Anthropic API key is set on the backend.
            Remove that setting to bring the built-in assistant back, or add <code>ANTHROPIC_API_KEY</code> to use a real model. Everything else in GigFlow works without it.
          </p>
        </div>
      )}

      {enabled && (
        <>
          {recovered.length > 0 && (
            <div className="mb-3 space-y-2" data-testid="waiting-panel">
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Waiting for your approval</p>
              {recovered.map((p) => (
                <ProposalCard key={p._id} id={p._id} summary={p.summary} expiresAt={p.expiresAt} />
              ))}
            </div>
          )}

          <div className="flex-1 overflow-y-auto space-y-5 pr-1" aria-live="polite">
            {turns.length === 0 && (
              <div className="pt-6">
                <p className="text-sm mb-3" style={{ color: 'var(--text-secondary)' }}>Try asking:</p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      onClick={() => send(s)}
                      className="text-sm px-3 py-2 rounded-xl border text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                      style={{ borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {turns.map((t) => (
              <div key={t.id} className="space-y-3">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 text-sm bg-brand-600 text-white whitespace-pre-wrap break-words">{t.question}</div>
                </div>

                {t.error && (
                  <div className="flex gap-2 text-sm rounded-xl border p-3 border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-300" role="alert">
                    <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> {t.error}
                  </div>
                )}

                {t.result && (
                  <div className="space-y-3 max-w-[92%]">
                    {t.result.trace.length > 0 && (
                      <div className="flex flex-wrap gap-1.5" aria-label="Tools used">
                        {t.result.trace.map((s, i) => (
                          <span key={i} className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full" style={{ backgroundColor: 'var(--bg-tertiary)', color: 'var(--text-secondary)' }}>
                            {s.ok ? <Check className="w-3 h-3 text-emerald-500" /> : <X className="w-3 h-3 text-red-500" />}
                            {toolLabel(s.tool)}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="text-sm whitespace-pre-wrap break-words rounded-2xl rounded-bl-md px-4 py-3 border" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }} data-testid="answer">
                      {t.result.answer}
                    </div>
                    {t.result.drafts.map((d, i) => <EmailDraftCard key={i} draft={d} />)}
                    {t.result.pendingActions.map((p) => (
                      <ProposalCard key={p.id} id={p.id} summary={p.summary} expiresAt={p.expiresAt} />
                    ))}
                    {t.result.outcome !== 'ok' && (
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        {t.result.outcome === 'max_steps' ? 'Stopped after reaching the step limit.' : t.result.outcome === 'timeout' ? 'Stopped because it took too long.' : t.result.outcome === 'max_tokens' ? 'The answer was cut off.' : 'Something went wrong while answering.'}
                      </p>
                    )}
                  </div>
                )}

                {!t.result && !t.error && (
                  <div className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }} data-testid="thinking">
                    <Loader2 className="w-4 h-4 animate-spin" /> Looking at your pipeline…
                  </div>
                )}
              </div>
            ))}
            <div ref={bottomRef} />
          </div>

          <form
            onSubmit={(e) => { e.preventDefault(); send(input); }}
            className="mt-3 flex items-end gap-2"
          >
            <label htmlFor="copilot-input" className="sr-only">Ask the Copilot</label>
            <textarea
              id="copilot-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }}
              maxLength={2000}
              rows={1}
              placeholder="Ask about leads, follow-ups or your pipeline…"
              className="flex-1 resize-none rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 max-h-32"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}
            />
            <Button type="submit" disabled={!input.trim() || chat.isPending} aria-label="Send">
              <SendHorizonal className="w-4 h-4" />
            </Button>
          </form>
          <p className="mt-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {builtin
              ? "This is GigFlow's built-in assistant. It understands a fixed set of questions about your pipeline and says so when it doesn't. It is not a language model, and nothing you type leaves this server."
              : 'AI can be wrong. Check important details on the lead itself. Lead text is treated as data, not instructions.'}
          </p>
        </>
      )}
    </div>
  );
};
