import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { analyticsApi } from '../../api/analytics';
import { ScoreBadge } from './ScoreBadge';

/** The highest-scoring open leads, each with the one next step the scoring rules suggest. */
export const TopOpportunities = () => {
  const { data, isLoading, isError } = useQuery({ queryKey: ['analytics', 'priorities'], queryFn: () => analyticsApi.priorities(5), refetchInterval: 60000 });
  const leads = data?.data?.leads ?? [];

  return (
    <section className="card p-5 sm:p-6" aria-labelledby="top-heading" data-testid="top-opportunities">
      <h2 id="top-heading" className="text-sm font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>Top opportunities</h2>
      <p className="text-[11px] mb-4" style={{ color: 'var(--text-muted)' }}>Open leads ranked by a transparent score. Open one to see why.</p>

      {isLoading && <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-12 w-full" />)}</div>}
      {isError && <p className="text-sm" role="alert" style={{ color: 'var(--text-secondary)' }}>Could not load priorities.</p>}
      {!isLoading && !isError && leads.length === 0 && <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>No open leads to rank.</p>}

      <ul className="divide-y" style={{ borderColor: 'var(--border)' }}>
        {leads.map((l) => (
          <li key={l.id} className="py-2.5 first:pt-0 last:pb-0">
            <Link to={`/leads/${l.id}`} className="flex items-start justify-between gap-3 hover:opacity-80">
              <div className="min-w-0">
                <p className="text-sm font-medium truncate" style={{ color: 'var(--text-primary)' }}>{l.name}</p>
                <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{l.stage} · {l.result.nextAction?.text}</p>
              </div>
              {l.result.score !== null && l.result.band && <ScoreBadge score={l.result.score} band={l.result.band} />}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
};
