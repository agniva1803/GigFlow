import { useQuery } from '@tanstack/react-query';
import { analyticsApi } from '../../api/analytics';

const pct = (v: number | null) => (v === null ? '—' : `${v}%`);

export const TeamTable = () => {
  const { data, isLoading } = useQuery({ queryKey: ['analytics', 'team'], queryFn: analyticsApi.team });
  const team = data?.data?.team ?? [];

  return (
    <section className="card p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>Team performance</h2>
      <p className="text-[11px] mb-4" style={{ color: 'var(--text-muted)' }}>
        A lead counts for its assignee, or for its creator when unassigned. Visible to admins only.
      </p>
      {isLoading ? (
        <div className="skeleton h-24 w-full" />
      ) : (
        <div className="overflow-x-auto -mx-1" role="region" aria-label="Team performance table" tabIndex={0}>
          <table className="w-full text-sm min-w-[520px]">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                {['Person', 'Leads', 'Open', 'Won', 'Lost', 'Win rate', 'Overdue'].map((h, i) => (
                  <th key={h} className={`px-1 py-2 font-semibold ${i > 0 ? 'text-right' : ''}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {team.map((r) => (
                <tr key={r.userId} className="border-t" style={{ borderColor: 'var(--border)' }}>
                  <td className="px-1 py-2.5">
                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{r.name}</span>
                    <span className="ml-2 text-xs capitalize" style={{ color: 'var(--text-muted)' }}>{r.role}</span>
                  </td>
                  <td className="px-1 py-2.5 text-right font-mono" style={{ color: 'var(--text-secondary)' }}>{r.leads}</td>
                  <td className="px-1 py-2.5 text-right font-mono" style={{ color: 'var(--text-secondary)' }}>{r.open}</td>
                  <td className="px-1 py-2.5 text-right font-mono" style={{ color: 'var(--text-secondary)' }}>{r.won}</td>
                  <td className="px-1 py-2.5 text-right font-mono" style={{ color: 'var(--text-secondary)' }}>{r.lost}</td>
                  <td className="px-1 py-2.5 text-right font-mono" style={{ color: 'var(--text-primary)' }}>{pct(r.winRate)}</td>
                  <td className={`px-1 py-2.5 text-right font-mono ${r.overdueTasks > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : ''}`} style={r.overdueTasks > 0 ? undefined : { color: 'var(--text-secondary)' }}>
                    {r.overdueTasks}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
