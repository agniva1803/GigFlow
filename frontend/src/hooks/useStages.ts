import { useQuery } from '@tanstack/react-query';
import { stagesApi } from '../api/stages';
import { fallbackStage } from '../lib/stageStyle';
import type { Stage } from '../types';

export const STAGES_KEY = ['stages'] as const;

export const useStages = () => {
  const query = useQuery({
    queryKey: STAGES_KEY,
    queryFn: stagesApi.list,
    staleTime: 5 * 60 * 1000,
  });
  const stages: Stage[] = [...(query.data?.data ?? [])].sort((a, b) => a.order - b.order);
  const byKey = new Map(stages.map((s) => [s.key, s]));
  const stageOf = (key: string): Stage => byKey.get(key) ?? fallbackStage(key);
  return { stages, stageOf, isLoading: query.isLoading };
};
