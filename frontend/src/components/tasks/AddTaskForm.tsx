import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Plus } from 'lucide-react';
import { tasksApi } from '../../api/tasks';
import { quickDueOptions, toLocalInput } from '../../lib/dates';
import { Button } from '../ui/Button';
import { useTaskActions } from '../../hooks/useTaskActions';

export const AddTaskForm = ({ leadId }: { leadId: string }) => {
  const { refresh, onError } = useTaskActions(leadId);
  const [title, setTitle] = useState('');
  const [due, setDue] = useState(() => toLocalInput(quickDueOptions()[0].date));
  const [error, setError] = useState('');

  const create = useMutation({
    mutationFn: () => tasksApi.create(leadId, { title: title.trim(), dueAt: new Date(due).toISOString() }),
    onSuccess: () => {
      toast.success('Follow-up added');
      setTitle('');
      refresh();
    },
    onError,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return setError('Describe the follow-up');
    if (!due || Number.isNaN(new Date(due).getTime())) return setError('Pick a date and time');
    setError('');
    create.mutate();
  };

  return (
    <form onSubmit={submit} className="space-y-2.5" aria-label="Add follow-up">
      <input
        className="input"
        placeholder="e.g. Send pricing proposal"
        aria-label="Follow-up title"
        value={title}
        maxLength={200}
        onChange={(e) => setTitle(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="datetime-local"
          className="input w-auto"
          aria-label="Due date and time"
          value={due}
          onChange={(e) => setDue(e.target.value)}
        />
        {quickDueOptions().map((o) => (
          <button
            type="button"
            key={o.label}
            onClick={() => setDue(toLocalInput(o.date))}
            className="px-2.5 py-1 rounded-full text-xs font-medium hover:opacity-80"
            style={{ backgroundColor: 'var(--bg-tertiary)', color: 'var(--text-secondary)' }}
          >
            {o.label}
          </button>
        ))}
        <Button type="submit" size="sm" isLoading={create.isPending} className="ml-auto">
          <Plus className="w-3.5 h-3.5" />
          Add
        </Button>
      </div>
      {error && <p className="text-xs text-red-600 dark:text-red-400" role="alert">{error}</p>}
    </form>
  );
};
