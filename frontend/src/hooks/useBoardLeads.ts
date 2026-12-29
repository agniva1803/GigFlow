import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { leadsApi } from '../api/leads';
import type { Lead, LeadFilters, Stage } from '../types';

/** Cards shown per column at first, and how many more each "Show more" adds. The API's page-size ceiling is 100. */
export const COLUMN_PAGE = 25;
export const COLUMN_MAX = 100;

/**
 * Loads the board one stage at a time.
 *
 * A single "latest 100 leads" query would drop the OLDEST leads, which are the ones that most need attention, and
 * would make every column count wrong once there are more than 100 leads. Instead each stage asks the server for
 * its own leads and its own total, so a column's number is the true count, not "how many I happened to load".
 */
export const useBoardLeads = (stages: Stage[], filters: Pick<LeadFilters, 'status' | 'source' | 'search' | 'sort'>, enabled: boolean) => {
  const [limits, setLimits] = useState<Record<string, number>>({});
  const limitOf = (key: string) => limits[key] ?? COLUMN_PAGE;

  const results = useQueries({
    queries: stages.map((stage) => {
      const params = { ...filters, status: stage.key, page: 1, limit: limitOf(stage.key) };
      return {
        queryKey: ['leads', 'board', params],
        queryFn: () => leadsApi.getLeads(params),
        // With a stage filter on, the other columns are not fetched (they would be empty by definition).
        enabled: enabled && (!filters.status || filters.status === stage.key),
        placeholderData: (prev: Awaited<ReturnType<typeof leadsApi.getLeads>> | undefined) => prev, // keep the cards while "Show more" loads
      };
    }),
  });

  const byId = new Map<string, Lead>();
  const totals: Record<string, number> = {};
  const ownLoaded: Record<string, number> = {};
  stages.forEach((stage, i) => {
    const rows = results[i]?.data?.data ?? [];
    ownLoaded[stage.key] = rows.length;
    totals[stage.key] = results[i]?.data?.pagination?.total ?? 0;
    for (const l of rows) byId.set(l._id, l);
  });

  const active = results.filter((_r, i) => !filters.status || filters.status === stages[i]?.key);
  return {
    leads: [...byId.values()],
    /** Server total for the stage, as of the last fetch. */
    totals,
    /** Rows each stage's own query returned (used to adjust a count while a card is mid-move). */
    ownLoaded,
    isLoading: stages.length === 0 || active.some((r) => r.isLoading),
    isError: active.some((r) => r.isError),
    isFetching: results.some((r) => r.isFetching),
    refetch: () => Promise.all(results.map((r) => r.refetch())),
    showMore: (key: string) => setLimits((l) => ({ ...l, [key]: Math.min(COLUMN_MAX, (l[key] ?? COLUMN_PAGE) + COLUMN_PAGE) })),
    limitOf,
  };
};
