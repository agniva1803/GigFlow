import { Response } from 'express';
import { Types } from 'mongoose';
import Lead from '../models/Lead';
import Activity from '../models/Activity';
import User from '../models/User';
import { AuthRequest, LeadStatus, LeadSource, ILead } from '../types';
import { assertStage, defaultStageKey, stageKeys, listStages } from '../services/stages';
import { sendSuccess } from '../utils/response';
import { logActivity, buildUpdateActivities } from '../utils/activityLogger';
import { notifyLeadChanges } from '../services/leadNotifications';
import { Actor, leadAccess, visibilityFilter, idOf } from '../policies/leadAccess';
import { AppError, asyncHandler } from '../utils/errors';
import { LeadListQuery, buildListFilter } from '../schemas/leadQuery';
import { capRows, leadsToCsv, MAX_EXPORT_ROWS } from '../utils/csv';

const actorOf = (req: AuthRequest): Actor => {
  if (!req.user) throw new AppError(401, 'Authentication required');
  return req.user;
};

const queryOf = (res: Response): LeadListQuery => res.locals.query as LeadListQuery;

const POPULATE_USERS = [
  { path: 'createdBy', select: 'name email' },
  { path: 'assignedTo', select: 'name email' },
];

/**
 * Loads a lead the actor is allowed to see. A lead the actor cannot see is a 404, exactly like one that does not
 * exist (and like a trashed lead to a stranger), so the API never confirms that someone else's lead exists.
 * 403 is only for a lead the actor CAN see but may not change (see canEdit / canDelete / canRestore below).
 */
const loadViewableLead = async (id: string, actor: Actor): Promise<InstanceType<typeof Lead>> => {
  const lead = await Lead.findById(id);
  if (!lead || !leadAccess.canView(actor, lead)) throw new AppError(404, 'Lead not found');
  return lead;
};

/**
 * Validates a requested assignee against both the permission policy and the
 * database. Returns undefined (no change), null (unassign) or a user id.
 */
const resolveAssignee = async (
  actor: Actor,
  lead: Pick<ILead, 'assignedTo'> | null,
  requested: unknown
): Promise<string | null | undefined> => {
  if (requested === undefined) return undefined;
  const target = requested === null || requested === '' ? null : String(requested);

  if (!leadAccess.canAssign(actor, lead, target)) {
    throw new AppError(403, 'You can only assign leads to yourself');
  }
  if (target !== null && !(await User.exists({ _id: target }))) {
    throw new AppError(400, 'Assigned user does not exist');
  }
  return target;
};

const pagination = (total: number, page: number, limit: number) => {
  const totalPages = Math.ceil(total / limit);
  return { total, page, limit, totalPages, hasNext: page < totalPages, hasPrev: page > 1 };
};

export const getLeads = asyncHandler<AuthRequest>(async (req, res) => {
  const actor = actorOf(req);
  const q = queryOf(res);
  const filter = { $and: [visibilityFilter(actor), buildListFilter(q)] };

  const [leads, total] = await Promise.all([
    Lead.find(filter)
      .sort({ createdAt: q.sort === 'oldest' ? 1 : -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .populate(POPULATE_USERS)
      .lean(),
    Lead.countDocuments(filter),
  ]);

  sendSuccess(res, leads, 'Leads fetched successfully', 200, pagination(total, q.page, q.limit));
});

/** The caller's trash: soft-deleted leads they are allowed to restore. */
export const listTrash = asyncHandler<AuthRequest>(async (req, res) => {
  const actor = actorOf(req);
  const q = queryOf(res);
  const filter = { $and: [visibilityFilter(actor, 'only'), buildListFilter(q)] };

  const [leads, total] = await Promise.all([
    Lead.find(filter)
      .sort({ deletedAt: -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .populate([...POPULATE_USERS, { path: 'deletedBy', select: 'name email' }])
      .lean(),
    Lead.countDocuments(filter),
  ]);

  sendSuccess(res, leads, 'Trash fetched successfully', 200, pagination(total, q.page, q.limit));
});

export const getLead = asyncHandler<AuthRequest>(async (req, res) => {
  const lead = await loadViewableLead(req.params['id'] as string, actorOf(req));
  await lead.populate(POPULATE_USERS);
  sendSuccess(res, lead);
});

export const createLead = asyncHandler<AuthRequest>(async (req, res) => {
  const actor = actorOf(req);
  const { name, email, status, source, notes, assignedTo } = req.body as {
    name: string;
    email: string;
    status?: LeadStatus;
    source: LeadSource;
    notes?: string;
    assignedTo?: string | null;
  };

  const assignee = await resolveAssignee(actor, null, assignedTo);
  if (status !== undefined) await assertStage(status);

  const lead = await Lead.create({
    name,
    email,
    status: status ?? (await defaultStageKey()),
    source,
    notes,
    assignedTo: assignee ?? undefined,
    createdBy: actor.id,
  });

  await logActivity({
    leadId: lead._id,
    actorId: actor.id,
    action: 'created',
    message: `Lead created from ${source}`,
  });

  if (assignee) {
    await logActivity({
      leadId: lead._id,
      actorId: actor.id,
      action: 'assigned',
      field: 'assignedTo',
      toValue: assignee,
      message: 'Lead reassigned',
    });
    await notifyLeadChanges({
      leadName: lead.name,
      actorId: actor.id,
      assigneeId: assignee,
      changes: [{ field: 'assignedTo', fromValue: '—', toValue: assignee }],
    });
  }

  await lead.populate(POPULATE_USERS);
  sendSuccess(res, lead, 'Lead created successfully', 201);
});

const EDITABLE_FIELDS = ['name', 'email', 'status', 'source', 'notes'] as const;

export const updateLead = asyncHandler<AuthRequest>(async (req, res) => {
  const actor = actorOf(req);
  const lead = await loadViewableLead(req.params['id'] as string, actor);

  if (!leadAccess.canEdit(actor, lead)) throw new AppError(403, 'Access denied');
  if (lead.deletedAt) throw new AppError(409, 'Lead is in the trash; restore it before editing');

  const body = req.body as Record<string, unknown>;
  const assignee = await resolveAssignee(actor, lead, body['assignedTo']);
  if (body['status'] !== undefined) await assertStage(String(body['status']));

  const before: Record<string, unknown> = {
    name: lead.name,
    email: lead.email,
    status: lead.status,
    source: lead.source,
    notes: lead.notes,
    assignedTo: idOf(lead.assignedTo),
  };

  // Explicit whitelist: createdBy, deletedAt, _id etc. can never be mass-assigned.
  for (const field of EDITABLE_FIELDS) {
    if (body[field] !== undefined) lead.set(field, body[field]);
  }
  if (assignee !== undefined) lead.set('assignedTo', assignee);
  await lead.save();

  const after: Record<string, unknown> = {
    name: lead.name,
    email: lead.email,
    status: lead.status,
    source: lead.source,
    notes: lead.notes,
    assignedTo: idOf(lead.assignedTo),
  };

  const changes = buildUpdateActivities(before, after, ['status', 'assignedTo', 'notes', 'name', 'email', 'source']);

  await Promise.all(
    changes.map((c) =>
      logActivity({
        leadId: lead._id,
        actorId: actor.id,
        action: c.action,
        field: c.field,
        fromValue: c.fromValue,
        toValue: c.toValue,
        message: c.message,
      })
    )
  );

  await notifyLeadChanges({
    leadName: lead.name,
    actorId: actor.id,
    assigneeId: idOf(lead.assignedTo),
    changes,
  });

  await lead.populate(POPULATE_USERS);
  sendSuccess(res, lead, 'Lead updated successfully');
});

/**
 * Soft delete. The lead and its whole Activity history stay in the database
 * (the audit trail must outlive the record); the lead just disappears from
 * normal views and can be restored.
 */
export const deleteLead = asyncHandler<AuthRequest>(async (req, res) => {
  const actor = actorOf(req);
  const lead = await loadViewableLead(req.params['id'] as string, actor);

  if (!leadAccess.canDelete(actor, lead)) throw new AppError(403, 'Access denied');
  if (lead.deletedAt) throw new AppError(409, 'Lead is already in the trash');

  lead.deletedAt = new Date();
  lead.deletedBy = new Types.ObjectId(actor.id);
  await lead.save();

  await logActivity({
    leadId: lead._id,
    actorId: actor.id,
    action: 'deleted',
    message: 'Lead moved to trash',
  });

  sendSuccess(res, null, 'Lead deleted successfully');
});

export const restoreLead = asyncHandler<AuthRequest>(async (req, res) => {
  const actor = actorOf(req);
  const lead = await loadViewableLead(req.params['id'] as string, actor);

  if (!leadAccess.canRestore(actor, lead)) throw new AppError(403, 'Access denied');
  if (!lead.deletedAt) throw new AppError(409, 'Lead is not in the trash');

  lead.deletedAt = null;
  lead.deletedBy = null;
  await lead.save();

  await logActivity({
    leadId: lead._id,
    actorId: actor.id,
    action: 'restored',
    message: 'Lead restored from trash',
  });

  await lead.populate(POPULATE_USERS);
  sendSuccess(res, lead, 'Lead restored successfully');
});

export const exportLeadsCSV = asyncHandler<AuthRequest>(async (req, res) => {
  const actor = actorOf(req);
  const q = queryOf(res);
  const filter = { $and: [visibilityFilter(actor), buildListFilter(q)] };

  const found = await Lead.find(filter)
    .sort({ createdAt: -1 })
    .limit(MAX_EXPORT_ROWS + 1)
    .lean();
  const { rows, truncated } = capRows(found);

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename=leads-export.csv');
  if (truncated) res.setHeader('X-Export-Truncated', 'true');
  res.status(200).send(leadsToCsv(rows));
});

export const getStats = asyncHandler<AuthRequest>(async (req, res) => {
  // visibilityFilter builds real ObjectIds: aggregate() $match does not
  // auto-cast strings, which previously made every bucket 0 for sales reps.
  const filter = visibilityFilter(actorOf(req));

  const [total, byStatus, bySource] = await Promise.all([
    Lead.countDocuments(filter),
    Lead.aggregate([{ $match: filter }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Lead.aggregate([{ $match: filter }, { $group: { _id: '$source', count: { $sum: 1 } } }]),
  ]);

  const statusMap = Object.fromEntries(byStatus.map((s) => [s._id, s.count]));
  const sourceMap = Object.fromEntries(bySource.map((s) => [s._id, s.count]));

  // One key per configured stage (zero-filled), so the UI never sees a hole.
  const stages = await listStages();
  const byStage: Record<string, number> = Object.fromEntries(stages.map((st) => [st.key, statusMap[st.key] ?? 0]));

  sendSuccess(res, {
    total,
    byStatus: byStage,
    bySource: {
      Website: sourceMap['Website'] ?? 0,
      Instagram: sourceMap['Instagram'] ?? 0,
      Referral: sourceMap['Referral'] ?? 0,
    },
  });
});

/**
 * Audit trail for one lead, newest first. Available for trashed leads too
 * (to whoever may view them) — history is not erased by deletion.
 */
export const getLeadActivity = asyncHandler<AuthRequest>(async (req, res) => {
  const lead = await loadViewableLead(req.params['id'] as string, actorOf(req));

  const activity = await Activity.find({ lead: lead._id })
    .sort({ createdAt: -1 })
    .populate('actor', 'name email role')
    .lean();

  sendSuccess(res, activity);
});

interface BulkImportRow {
  name?: unknown;
  email?: unknown;
  status?: unknown;
  source?: unknown;
  notes?: unknown;
}

interface BulkImportResult {
  row: number;
  name?: string;
  email?: string;
  error: string;
}

const VALID_SOURCES: LeadSource[] = ['Website', 'Instagram', 'Referral'];
const EMAIL_REGEX = /^\S+@\S+\.\S+$/;
const MAX_BULK_ROWS = 500;

/**
 * Bulk-creates leads from a parsed CSV/JSON row array. Validates every row
 * independently so one bad row doesn't reject the whole batch — the response
 * reports created count alongside a per-row error list, which is the pattern
 * spreadsheet-import tools (Stripe, HubSpot, etc.) use.
 */
export const bulkImportLeads = asyncHandler<AuthRequest>(async (req, res) => {
  const actor = actorOf(req);

  const { rows } = req.body as { rows?: BulkImportRow[] };

  if (!Array.isArray(rows) || rows.length === 0) {
    throw new AppError(400, 'Request body must include a non-empty "rows" array');
  }
  if (rows.length > MAX_BULK_ROWS) {
    throw new AppError(400, `Cannot import more than ${MAX_BULK_ROWS} rows in a single request`);
  }

  const validStatuses = await stageKeys();
  const fallbackStatus = await defaultStageKey();
  const errors: BulkImportResult[] = [];
  const valid: { name: string; email: string; status: LeadStatus; source: LeadSource; notes?: string }[] = [];

  rows.forEach((row, index) => {
    const rowNum = index + 1;
    // Row values are untrusted: anything that is not a string is treated as missing.
    const name = typeof row?.name === 'string' ? row.name.trim() : '';
    const email = typeof row?.email === 'string' ? row.email.trim().toLowerCase() : '';
    const statusRaw = typeof row?.status === 'string' ? row.status.trim() : fallbackStatus;
    const sourceRaw = typeof row?.source === 'string' ? row.source.trim() : '';
    const notes = typeof row?.notes === 'string' ? row.notes.trim().slice(0, 500) : undefined;

    if (name.length < 2 || name.length > 100) {
      errors.push({ row: rowNum, name, email, error: 'Name must be between 2 and 100 characters' });
      return;
    }
    if (!EMAIL_REGEX.test(email)) {
      errors.push({ row: rowNum, name, email, error: 'Invalid or missing email' });
      return;
    }
    if (!VALID_SOURCES.includes(sourceRaw as LeadSource)) {
      errors.push({ row: rowNum, name, email, error: `Source must be one of: ${VALID_SOURCES.join(', ')}` });
      return;
    }
    // An unknown or blank stage in a CSV falls back to the first stage rather than rejecting the row.
    const status = validStatuses.includes(statusRaw) ? statusRaw : fallbackStatus;

    valid.push({ name, email, status, source: sourceRaw as LeadSource, notes });
  });

  const created = await Lead.insertMany(
    valid.map((row) => ({ ...row, createdBy: actor.id })),
    { ordered: false }
  );

  await Promise.all(
    created.map((lead) =>
      logActivity({
        leadId: lead._id,
        actorId: actor.id,
        action: 'created',
        message: `Lead imported via bulk CSV upload (source: ${lead.source})`,
      })
    )
  );

  sendSuccess(
    res,
    { createdCount: created.length, errorCount: errors.length, errors },
    `Imported ${created.length} of ${rows.length} rows`,
    created.length > 0 ? 201 : 400
  );
});
