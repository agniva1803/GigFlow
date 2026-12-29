import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Trophy, Layers, Percent, AlarmClock, AlertTriangle } from 'lucide-react';
import type { ElementType } from 'react';
import { analyticsApi } from '../api/analytics';
import { tasksApi } from '../api/tasks';
import { TopOpportunities } from '../components/scoring/TopOpportunities';
import { useAuthStore } from '../store/authStore';
import { StatCardSkeleton } from '../components/ui/Skeleton';
import { STAGE_STYLES, localDayBounds } from '../lib/stageStyle';
import { TeamTable } from '../components/analytics/TeamTable';
import { StatusBadge } from '../components/ui/Badge';
import { ErrorState } from '../components/ui/ErrorState';
import { SampleDataBanner } from '../components/sample/SampleDataBanner';

const pct = (v: number | null) => (v === null ? '—' : `${v}%`);

const Kpi = ({ label, value, hint, icon: Icon, tone, scope }: { label: string; value: string | number; hint?: string; icon: ElementType; tone: string; scope?: Scope }) => (
  <div className="card p-4 sm:p-5">
    <div className={`w-9 h-9 rounded-xl flex items-center justify-center mb-3 ${tone}`}>
      <Icon className="w-4.5 h-4.5" />
    </div>
    <p className="text-2xl font-display font-bold" style={{ color: 'var(--text-primary)' }}>{value}</p>
    <p className="text-xs font-medium mt-0.5" style={{ color: 'var(--text-muted)' }}>{label}</p>
    {hint && <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>{hint}</p>}
    {scope && <div className="mt-2"><ScopeTag scope={scope} /></div>}
  </div>
);

/** Whether a number describes the pipeline as it is right now, or results over every closed lead regardless of date. */
export type Scope = 'now' | 'all-time';
const ScopeTag = ({ scope }: { scope: Scope }) => (
  <span
    data-testid={`scope-${scope}`}
    className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-md ${scope === 'now' ? 'bg-sky-50 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}
    title={scope === 'now' ? 'Describes the pipeline as it is right now' : 'Counts every won and lost lead ever recorded; there is no date filter'}
  >
    {scope === 'now' ? 'Right now' : 'All time'}
  </span>
);

const Section = ({ title, scope, children, className = '' }: { title: string; scope?: Scope; children: React.ReactNode; className?: string }) => (
  <section className={`card p-5 ${className}`}>
    <div className="flex items-center justify-between gap-2 mb-4">
      <h2 className="text-sm font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{title}</h2>
      {scope && <ScopeTag scope={scope} />}
    </div>
    {children}
  </section>
);

export const DashboardPage = () => {
  const { user } = useAuthStore();

  const { data: overviewRes, isLoading, isError, refetch } = useQuery({
    queryKey: ['analytics', 'overview'],
    queryFn: analyticsApi.overview,
    refetchInterval: 60000,
  });
  const { data: summaryRes } = useQuery({
    queryKey: ['task-summary'],
    queryFn: () => tasksApi.summary(localDayBounds().dayEnd),
  });

  const o = overviewRes?.data;
  const overdue = summaryRes?.data?.overdue ?? 0;
  const maxFunnel = Math.max(1, ...(o?.funnel.map((f) => f.count) ?? [1]));
  const maxAge = Math.max(1, ...(o?.ageing.buckets.map((b) => b.count) ?? [1]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-display font-bold" style={{ color: 'var(--text-primary)' }}>Dashboard</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
          Welcome back, <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>{user?.name}</span>
          {user?.role === 'admin' && <span className="ml-1.5 text-xs px-1.5 py-0.5 rounded bg-brand-100 dark:bg-brand-900/30 text-brand-700 dark:text-brand-400 font-medium">Admin</span>}
          <span className="ml-2">· {user?.role === 'admin' ? 'All sales reps' : 'Your pipeline'}</span>
        </p>
      </div>

      <SampleDataBanner leadTotal={o?.total} />

      {isError && !o && (
        <ErrorState
          title="Couldn't load the dashboard"
          message="The numbers aren't shown because they could not be fetched, not because they are zero. Check your connection and try again."
          onRetry={() => void refetch()}
        />
      )}
      {isError && o && (
        <p className="text-xs rounded-xl px-3 py-2 bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300" role="alert">
          Couldn't refresh the numbers; showing the last ones loaded. <button className="underline" onClick={() => void refetch()}>Try again</button>
        </p>
      )}

      {overdue > 0 && (
        <Link to="/tasks" className="flex items-center gap-3 rounded-2xl px-4 py-3 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 hover:opacity-90">
          <AlarmClock className="w-4 h-4 flex-shrink-0" />
          <span className="text-sm font-medium">You have {overdue} overdue follow-up{overdue > 1 ? 's' : ''}.</span>
          <span className="ml-auto text-xs underline">Review</span>
        </Link>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {isError && !o ? null : isLoading || !o ? (
          Array.from({ length: 4 }).map((_, i) => <StatCardSkeleton key={i} />)
        ) : (
          <>
            <Kpi label="Total leads" value={o.total} hint="Excludes the trash" scope="now" icon={Layers} tone="bg-brand-100 text-brand-700 dark:bg-brand-900/30 dark:text-brand-400" />
            <Kpi label="In progress" value={o.conversion.open} hint="In open stages" scope="now" icon={Layers} tone="bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400" />
            <Kpi label="Won" value={o.conversion.won} hint="Every lead ever won" scope="all-time" icon={Trophy} tone="bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400" />
            <Kpi
              label="Win rate"
              value={pct(o.conversion.winRate)}
              hint={o.conversion.winRate === null ? 'No closed leads yet' : `${o.conversion.won} won of ${o.conversion.won + o.conversion.lost} closed`}
              scope="all-time"
              icon={Percent}
              tone="bg-purple-100 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400"
            />
          </>
        )}
      </div>

      {o && o.total === 0 && (
        <div className="card p-8 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
          No leads yet. <Link to="/leads" className="text-brand-700 dark:text-brand-400 underline">Add your first lead</Link> to see the funnel.
        </div>
      )}

      {o && o.total > 0 && (
        <>
          <TopOpportunities />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
            <Section title="Pipeline funnel" scope="now">
              <ul className="space-y-3">
                {o.funnel.map((f) => (
                  <li key={f.key}>
                    <div className="flex items-baseline justify-between text-sm mb-1">
                      <span style={{ color: 'var(--text-primary)' }}>{f.label}</span>
                      <span className="font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {f.count}
                        {f.avgDaysInStage !== null && <span style={{ color: 'var(--text-muted)' }}> · avg {f.avgDaysInStage}d here</span>}
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full" style={{ backgroundColor: 'var(--bg-tertiary)' }}>
                      <div className={`h-2.5 rounded-full transition-all duration-700 ${STAGE_STYLES[f.color].bar}`} style={{ width: `${(f.count / maxFunnel) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] mt-4" style={{ color: 'var(--text-muted)' }}>
                Where leads are right now. "Avg days here" is how long open leads have sat in their current stage.
              </p>
            </Section>

            <Section title="Lead ageing (open leads)" scope="now">
              <ul className="space-y-3">
                {o.ageing.buckets.map((b, i) => (
                  <li key={b.label}>
                    <div className="flex items-baseline justify-between text-sm mb-1">
                      <span style={{ color: 'var(--text-primary)' }}>{b.label}</span>
                      <span className="font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>{b.count}</span>
                    </div>
                    <div className="h-2.5 rounded-full" style={{ backgroundColor: 'var(--bg-tertiary)' }}>
                      <div className={`h-2.5 rounded-full transition-all duration-700 ${i === 3 ? 'bg-red-500' : i === 2 ? 'bg-amber-500' : 'bg-brand-500'}`} style={{ width: `${(b.count / maxAge) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
              {o.ageing.stale.length > 0 && (
                <div className="mt-5 pt-4 border-t" style={{ borderColor: 'var(--border)' }}>
                  <p className="text-xs font-medium mb-2 flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-500" /> Waiting longest
                  </p>
                  <ul className="space-y-1.5">
                    {o.ageing.stale.map((l) => (
                      <li key={l._id} className="flex items-center gap-2 text-sm">
                        <Link to={`/leads/${l._id}`} className="truncate hover:underline flex-1" style={{ color: 'var(--text-primary)' }}>{l.name}</Link>
                        <StatusBadge status={l.status} />
                        <span className="font-mono text-xs w-10 text-right" style={{ color: 'var(--text-muted)' }}>{l.daysInStage}d</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Section>
          </div>

          <Section title="Performance by source" scope="all-time">
            <div className="overflow-x-auto -mx-1" role="region" aria-label="Performance by source table" tabIndex={0}>
              <table className="w-full text-sm min-w-[420px]">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    <th className="px-1 py-2 font-semibold">Source</th>
                    <th className="px-1 py-2 font-semibold text-right">Leads</th>
                    <th className="px-1 py-2 font-semibold text-right">Won</th>
                    <th className="px-1 py-2 font-semibold text-right">Lost</th>
                    <th className="px-1 py-2 font-semibold text-right">Win rate</th>
                  </tr>
                </thead>
                <tbody>
                  {o.bySource.map((s) => (
                    <tr key={s.source} className="border-t" style={{ borderColor: 'var(--border)' }}>
                      <td className="px-1 py-2.5 font-medium" style={{ color: 'var(--text-primary)' }}>{s.source}</td>
                      <td className="px-1 py-2.5 text-right font-mono" style={{ color: 'var(--text-secondary)' }}>{s.total}</td>
                      <td className="px-1 py-2.5 text-right font-mono" style={{ color: 'var(--text-secondary)' }}>{s.won}</td>
                      <td className="px-1 py-2.5 text-right font-mono" style={{ color: 'var(--text-secondary)' }}>{s.lost}</td>
                      <td className="px-1 py-2.5 text-right font-mono" style={{ color: 'var(--text-primary)' }}>{pct(s.winRate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] mt-3" style={{ color: 'var(--text-muted)' }}>
              Win rate = won ÷ (won + lost), over every closed lead of that source regardless of when it closed. It is a record of past results, not a forecast, and it shows “—” until a source has at least one closed lead. “Leads” counts the source's current leads.
            </p>
          </Section>

          {o.truncated && (
            <p className="text-xs rounded-xl px-3 py-2 bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300" role="status">
              Analytics cover the first 20,000 leads only.
            </p>
          )}
        </>
      )}

      {user?.role === 'admin' && <TeamTable />}
    </div>
  );
};
