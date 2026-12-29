import { Link } from 'react-router-dom';
import { Check, Trash2 } from 'lucide-react';
import type { Task } from '../../types';
import { formatDue } from '../../lib/dates';

interface TaskItemProps {
  task: Task;
  showLead?: boolean;
  busy?: boolean;
  onToggle: (task: Task) => void;
  onDelete: (task: Task) => void;
}

export const TaskItem = ({ task, showLead = true, busy, onToggle, onDelete }: TaskItemProps) => {
  const done = !!task.completedAt;
  const due = formatDue(task.dueAt);
  const lead = typeof task.lead === 'object' ? task.lead : null;
  const assignee = typeof task.assignedTo === 'object' ? task.assignedTo.name : null;

  return (
    <li className="flex items-start gap-3 p-3 rounded-xl border" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-secondary)' }}>
      <button
        onClick={() => onToggle(task)}
        disabled={busy}
        role="checkbox"
        aria-checked={done}
        aria-label={done ? `Reopen: ${task.title}` : `Mark done: ${task.title}`}
        className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 transition-colors disabled:opacity-50 ${
          done ? 'bg-green-500 border-green-500 text-white' : 'hover:border-brand-500'
        }`}
        style={done ? undefined : { borderColor: 'var(--border-strong)' }}
      >
        {done && <Check className="w-3.5 h-3.5" />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-medium ${done ? 'line-through' : ''}`} style={{ color: done ? 'var(--text-muted)' : 'var(--text-primary)' }}>
          {task.title}
        </p>
        {task.notes && <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>{task.notes}</p>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs">
          {done ? (
            <span style={{ color: 'var(--text-muted)' }}>Done {new Date(task.completedAt!).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
          ) : (
            <span className={due.overdue ? 'text-red-600 dark:text-red-400 font-medium' : due.today ? 'text-amber-600 dark:text-amber-400 font-medium' : ''} style={!due.overdue && !due.today ? { color: 'var(--text-muted)' } : undefined}>
              {due.overdue ? 'Overdue · ' : ''}{due.text}
            </span>
          )}
          {showLead && lead && (
            <Link to={`/leads/${lead._id}`} className="hover:underline text-brand-700 dark:text-brand-400">{lead.name}</Link>
          )}
          {assignee && <span style={{ color: 'var(--text-muted)' }}>{assignee}</span>}
        </div>
      </div>
      <button
        onClick={() => onDelete(task)}
        disabled={busy}
        aria-label={`Delete follow-up: ${task.title}`}
        className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-500 transition-colors disabled:opacity-50"
        style={{ color: 'var(--text-muted)' }}
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </li>
  );
};
