import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { tasksApi } from '../api/tasks';
import type { Task } from '../types';

type ApiError = { response?: { data?: { message?: string } } };

/** Complete / reopen / delete, plus refreshing every view a task shows up in. */
export const useTaskActions = (leadId?: string) => {
  const queryClient = useQueryClient();
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
    queryClient.invalidateQueries({ queryKey: ['task-summary'] });
    queryClient.invalidateQueries({ queryKey: ['analytics'] });
    queryClient.invalidateQueries({ queryKey: ['lead-score'] });
    if (leadId) {
      queryClient.invalidateQueries({ queryKey: ['lead-tasks', leadId] });
      queryClient.invalidateQueries({ queryKey: ['lead-activity', leadId] });
    }
  };
  const onError = (e: ApiError) => toast.error(e.response?.data?.message ?? 'Something went wrong');

  const toggle = useMutation({
    mutationFn: (t: Task) => (t.completedAt ? tasksApi.reopen(t._id) : tasksApi.complete(t._id)),
    onSuccess: refresh,
    onError,
  });
  const remove = useMutation({
    mutationFn: (t: Task) => tasksApi.remove(t._id),
    onSuccess: () => {
      refresh();
      toast.success('Follow-up deleted');
    },
    onError,
  });
  return { toggle, remove, refresh, onError };
};
