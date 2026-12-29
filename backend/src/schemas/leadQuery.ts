import { z } from 'zod';
import { QueryFilter } from 'mongoose';
import { ILead } from '../types';
import { escapeRegex } from '../utils/security';
import { STAGE_KEY_PATTERN } from '../services/stages';

const blankToUndefined = (v: unknown): unknown => (typeof v === 'string' && v.trim() === '' ? undefined : v);

/**
 * Query-string contract for GET /leads and GET /leads/export/csv.
 * Everything arrives as a string (or an array/object if a client sends
 * `?status[$ne]=x`), so every field is validated, not cast.
 */
export const leadListQuerySchema = z.object({
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(100000).default(1)),
  limit: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(100).default(10)),
  // Shape only; membership in the configured stages is checked by validateStageQuery.
  status: z.preprocess(blankToUndefined, z.string().regex(STAGE_KEY_PATTERN).optional()),
  source: z.preprocess(blankToUndefined, z.enum(['Website', 'Instagram', 'Referral']).optional()),
  search: z.preprocess(blankToUndefined, z.string().trim().max(100).optional()),
  sort: z.preprocess(blankToUndefined, z.enum(['latest', 'oldest']).default('latest')),
});

export type LeadListQuery = z.infer<typeof leadListQuerySchema>;

/**
 * Builds the user-controlled part of the Mongo filter. Search text is
 * regex-escaped, so `.*`, `(a+)+$` (ReDoS) and similar are matched literally.
 */
export const buildListFilter = (q: Pick<LeadListQuery, 'status' | 'source' | 'search'>): QueryFilter<ILead> => {
  const filter: QueryFilter<ILead> = {};
  if (q.status) filter.status = q.status;
  if (q.source) filter.source = q.source;
  if (q.search) {
    const rx = new RegExp(escapeRegex(q.search), 'i');
    filter.$or = [{ name: rx }, { email: rx }];
  }
  return filter;
};
