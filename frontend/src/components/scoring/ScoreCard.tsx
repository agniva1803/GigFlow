import { useQuery } from '@tanstack/react-query';
import { Gauge, Info } from 'lucide-react';
import { analyticsApi } from '../../api/analytics';
import { ScoreBadge } from './ScoreBadge';

/**
 * Shows the score AND the arithmetic behind it. The server returns every factor
 * with its points and a reason; nothing here is computed in the browser.
 */
export const ScoreCard = ({ leadId }: { leadId: string }) => {
  const { data, isLoading, isError } = useQuery({ queryKey: ['lead-score', leadId], queryFn: () => analyticsApi.leadScore(leadId) });
  const r = data?.data?.result;

  return (
    <section className="card p-5 sm:p-6" aria-labelledby="score-heading">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 id="score-heading" className="text-sm font-semibold uppercase tracking-wider flex items-center gap-2" style={{ color: 'var(--text-muted)' }}>
          <Gauge className="w-4 h-4" /> Lead score
        </h2>
        {r?.applicable && r.score !== null && r.band && <span data-testid="score-badge"><ScoreBadge score={r.score} band={r.band} /></span>}
      </div>

      {isLoading && <div className="skeleton h-24 w-full" />}
      {isError && <p className="text-sm" style={{ color: 'var(--text-secondary)' }} role="alert">Could not load the score.</p>}

      {r && !r.applicable && (
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Closed leads (won or lost) are not scored.</p>
      )}

      {r && r.applicable && (
        <>
          {r.nextAction && (
            <p className="text-sm font-medium mb-4" style={{ color: 'var(--text-primary)' }} data-testid="next-action">
              Next: {r.nextAction.text}
            </p>
          )}
          <ul className="space-y-2.5" data-testid="score-factors">
            <li className="flex items-baseline justify-between text-sm">
              <span style={{ color: 'var(--text-muted)' }}>Starting point</span>
              <span className="font-mono" style={{ color: 'var(--text-secondary)' }} data-testid="score-base">{r.base}</span>
            </li>
            {r.factors.map((f) => (
              <li key={f.key} className="text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <span style={{ color: 'var(--text-primary)' }}>{f.label}</span>
                  <span data-testid="factor-points" className={`font-mono font-semibold ${f.points > 0 ? 'text-emerald-700 dark:text-emerald-400' : f.points < 0 ? 'text-red-700 dark:text-red-400' : ''}`} style={f.points === 0 ? { color: 'var(--text-muted)' } : undefined}>
                    {f.points > 0 ? `+${f.points}` : f.points}
                  </span>
                </div>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{f.reason}</p>
              </li>
            ))}
            {r.rawScore !== null && r.score !== null && r.rawScore !== r.score && (
              <li className="text-xs" style={{ color: 'var(--text-muted)' }}>Total {r.rawScore}, capped to {r.score} (scores run 0–100).</li>
            )}
          </ul>
          <p className="mt-4 text-[11px] flex gap-1.5" style={{ color: 'var(--text-muted)' }}>
            <Info className="w-3.5 h-3.5 shrink-0 mt-px" /> {r.disclaimer} The weights are fixed rules, not learned from your data.
          </p>
        </>
      )}
    </section>
  );
};
