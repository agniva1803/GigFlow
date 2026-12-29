import { useQuery } from '@tanstack/react-query';
import { CalendarClock } from 'lucide-react';
import { tasksApi } from '../../api/tasks';
import { useTaskActions } from '../../hooks/useTaskActions';
import { AddTaskForm } from './AddTaskForm';
import { TaskItem } from './TaskItem';

export const LeadTasks = ({ leadId, canAdd }: { leadId: string; canAdd: boolean }) => {
  const { data, isLoading } = useQuery({ queryKey: ['lead-tasks', leadId], queryFn: () => tasksApi.forLead(leadId) });
  const { toggle, remove } = useTaskActions(leadId);
  const tasks = data?.data ?? [];
  const busy = toggle.isPending || remove.isPending;

  return (
    <div className="card p-5 sm:p-6">
      <div className="flex items-center gap-2 mb-4">
        <CalendarClock className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
        <h2 className="text-sm font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Follow-ups</h2>
      </div>
      {canAdd && <div className="mb-4"><AddTaskForm leadId={leadId} /></div>}
      {isLoading ? (
        <div className="skeleton h-12 w-full" />
      ) : tasks.length === 0 ? (
        <p className="text-sm py-2" style={{ color: 'var(--text-muted)' }}>No follow-ups yet.{canAdd ? ' Add one so this lead does not go cold.' : ''}</p>
      ) : (
        <ul className="space-y-2">
          {tasks.map((t) => (
            <TaskItem key={t._id} task={t} showLead={false} busy={busy} onToggle={(x) => toggle.mutate(x)} onDelete={(x) => remove.mutate(x)} />
          ))}
        </ul>
      )}
    </div>
  );
};
