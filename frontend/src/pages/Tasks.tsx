import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { tasksApi } from '../api/tasks';
import { useTaskActions } from '../hooks/useTaskActions';
import { useAuthStore } from '../store/authStore';
import { localDayBounds } from '../lib/stageStyle';
import { TaskItem } from '../components/tasks/TaskItem';
import { ErrorState } from '../components/ui/ErrorState';
import type { TaskState } from '../types';

const TABS: { state: TaskState; label: string }[] = [
  { state: 'overdue', label: 'Overdue' },
  { state: 'today', label: 'Today' },
  { state: 'upcoming', label: 'Upcoming' },
  { state: 'open', label: 'All open' },
  { state: 'done', label: 'Done' },
];

const EMPTY: Record<TaskState, string> = {
  overdue: 'Nothing overdue. Nice.',
  today: 'Nothing else due today.',
  upcoming: 'Nothing scheduled after today. Add follow-ups from a lead.',
  open: 'No open follow-ups. Add them from a lead.',
  done: 'Completed follow-ups show up here.',
  all: '',
};

export const TasksPage = () => {
  const { user } = useAuthStore();
  const [state, setState] = useState<TaskState>('overdue');
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const { toggle, remove } = useTaskActions();

  const { data: summaryRes } = useQuery({
    queryKey: ['task-summary'],
    queryFn: () => tasksApi.summary(localDayBounds().dayEnd),
  });
  const summary = summaryRes?.data;

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['tasks', state, scope],
    queryFn: () => tasksApi.list({ state, scope, ...localDayBounds() }),
  });
  const tasks = data?.data ?? [];
  const busy = toggle.isPending || remove.isPending;
  const count = (s: TaskState) =>
    s === 'overdue' ? summary?.overdue : s === 'today' ? summary?.dueToday : s === 'upcoming' ? summary?.upcoming : s === 'open' ? summary?.open : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-display font-bold" style={{ color: 'var(--text-primary)' }}>Follow-ups</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Reminders show here and in the sidebar badge. They are not emailed or pushed.
          </p>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }} data-testid="task-legend">
            <strong>Overdue</strong> is past its time · <strong>Today</strong> is due later today · <strong>Upcoming</strong> is due after today. Each open follow-up is in exactly one of them.
          </p>
        </div>
        {user?.role === 'admin' && (
          <div className="inline-flex rounded-xl p-0.5" role="group" aria-label="Scope" style={{ backgroundColor: 'var(--bg-tertiary)' }}>
            {(['mine', 'all'] as const).map((s) => (
              <button
                key={s}
                aria-pressed={scope === s}
                onClick={() => setScope(s)}
                className={`px-3 py-1.5 rounded-[10px] text-xs font-medium ${scope === s ? 'bg-white dark:bg-slate-700 shadow-sm' : ''}`}
                style={{ color: scope === s ? 'var(--text-primary)' : 'var(--text-muted)' }}
              >
                {s === 'mine' ? 'Mine' : 'Everyone'}
              </button>
            ))}
          </div>
        )}
      </div>

      <div role="tablist" aria-label="Follow-up filter" className="flex gap-1 overflow-x-auto border-b" style={{ borderColor: 'var(--border)' }}>
        {TABS.map((t) => {
          const n = count(t.state);
          const active = state === t.state;
          return (
            <button
              key={t.state}
              role="tab"
              aria-selected={active}
              onClick={() => setState(t.state)}
              className={`px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition-colors ${active ? 'border-brand-600 text-brand-600 dark:text-brand-400 dark:border-brand-400' : 'border-transparent'}`}
              style={active ? undefined : { color: 'var(--text-secondary)' }}
            >
              {t.label}
              {n !== undefined && n > 0 && (
                <span className={`ml-2 text-xs px-1.5 py-0.5 rounded-full ${t.state === 'overdue' ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' : ''}`} style={t.state === 'overdue' ? undefined : { backgroundColor: 'var(--bg-tertiary)', color: 'var(--text-muted)' }}>
                  {n}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {isError ? (
        <ErrorState
          title="Couldn't load your follow-ups"
          message="They are not gone and nothing was changed. Check your connection and try again."
          onRetry={() => void refetch()}
        />
      ) : isLoading ? (
        <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="skeleton h-16 w-full" />)}</div>
      ) : tasks.length === 0 ? (
        <div className="card py-14 flex flex-col items-center gap-2 text-center">
          <CheckCircle2 className="w-8 h-8" style={{ color: 'var(--text-muted)' }} />
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{EMPTY[state]}</p>
        </div>
      ) : (
        <ul className="space-y-2" aria-live="polite">
          {tasks.map((t) => (
            <TaskItem key={t._id} task={t} busy={busy} onToggle={(x) => toggle.mutate(x)} onDelete={(x) => remove.mutate(x)} />
          ))}
        </ul>
      )}
      {!isError && tasks.length >= 200 && (
        <p className="text-xs rounded-xl px-3 py-2 bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300" role="status">
          Showing the first 200. Complete or delete some, and the rest will appear.
        </p>
      )}
    </div>
  );
};
