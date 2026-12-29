import { useQuery } from '@tanstack/react-query';
import { usersApi } from '../api/users';
import { useAuthStore } from '../store/authStore';
import type { Assignee } from '../types';

/** Keyed by user id so switching accounts never shows the previous account's list. */
export const useAssignees = () => {
  const userId = useAuthStore((s) => s.user?.id);
  const query = useQuery({
    queryKey: ['assignees', userId],
    queryFn: usersApi.listAssignable,
    enabled: !!userId,
    staleTime: 60 * 1000,
  });
  const assignees: Assignee[] = query.data?.data ?? [];
  return { assignees, isLoading: query.isLoading, isError: query.isError, refetch: query.refetch };
};
