import type { Lead, User } from '../types';

/**
 * UI-side mirror of backend/src/policies/leadAccess.ts. It only decides which
 * buttons to show; the server re-checks every request and is the authority.
 */
const idOf = (ref: unknown): string | undefined => {
  if (ref == null) return undefined;
  if (typeof ref === 'string') return ref;
  if (typeof ref === 'object' && '_id' in ref) return String((ref as { _id: unknown })._id);
  return undefined;
};

export const canEditLead = (user: User | null, lead: Lead): boolean =>
  !!user && (user.role === 'admin' || idOf(lead.createdBy) === user.id || idOf(lead.assignedTo) === user.id);

export const canDeleteLead = (user: User | null, lead: Lead): boolean =>
  !!user && (user.role === 'admin' || idOf(lead.createdBy) === user.id);
