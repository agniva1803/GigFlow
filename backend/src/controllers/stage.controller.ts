import { trusted } from 'mongoose';
import { Response } from 'express';
import Stage, { STAGE_COLORS, StageColor, StageKind } from '../models/Stage';
import Lead from '../models/Lead';
import { AuthRequest } from '../types';
import { sendSuccess } from '../utils/response';
import { AppError, asyncHandler } from '../utils/errors';
import { escapeRegex } from '../utils/security';
import { listStages, keyFromLabel, MAX_STAGES, STAGE_KEY_PATTERN } from '../services/stages';

const KINDS: StageKind[] = ['open', 'won', 'lost'];

const str = (v: unknown, field: string, max = 30): string => {
  if (typeof v !== 'string' || v.trim().length === 0 || v.trim().length > max) {
    throw new AppError(400, `${field} must be a non-empty string up to ${max} characters`);
  }
  return v.trim();
};
const color = (v: unknown): StageColor => {
  if (!STAGE_COLORS.includes(v as StageColor)) throw new AppError(400, `color must be one of: ${STAGE_COLORS.join(', ')}`);
  return v as StageColor;
};
const kind = (v: unknown): StageKind => {
  if (!KINDS.includes(v as StageKind)) throw new AppError(400, `kind must be one of: ${KINDS.join(', ')}`);
  return v as StageKind;
};

/** Any signed-in user may read the pipeline (the board needs it). */
export const getStages = asyncHandler<AuthRequest>(async (_req, res: Response) => {
  sendSuccess(res, await listStages());
});

// ---- admin-only (enforced by the router) ---------------------------------

export const createStage = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const label = str(body['label'], 'label');
  const key = keyFromLabel(label);
  if (!STAGE_KEY_PATTERN.test(key)) throw new AppError(400, 'label must contain at least one letter');

  const existing = await listStages();
  if (existing.length >= MAX_STAGES) throw new AppError(409, `A pipeline can have at most ${MAX_STAGES} stages`);
  if (existing.some((s) => s.key.toLowerCase() === key.toLowerCase() || s.label.toLowerCase() === label.toLowerCase())) {
    throw new AppError(409, 'A stage with this name already exists');
  }

  const stage = await Stage.create({
    key,
    label,
    order: existing.length,
    color: body['color'] === undefined ? 'slate' : color(body['color']),
    kind: body['kind'] === undefined ? 'open' : kind(body['kind']),
  });
  sendSuccess(res, stage, 'Stage created', 201);
});

/** label / color / kind are editable. The key is immutable: leads reference it. */
export const updateStage = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const stage = await Stage.findById(req.params['id']);
  if (!stage) throw new AppError(404, 'Stage not found');
  const body = req.body as Record<string, unknown>;

  if (body['label'] !== undefined) {
    const label = str(body['label'], 'label');
    const clash = await Stage.findOne({ _id: trusted({ $ne: stage._id }), label: new RegExp(`^${escapeRegex(label)}$`, 'i') });
    if (clash) throw new AppError(409, 'A stage with this name already exists');
    stage.label = label;
  }
  if (body['color'] !== undefined) stage.color = color(body['color']);
  if (body['kind'] !== undefined) {
    const next = kind(body['kind']);
    if (stage.kind === 'open' && next !== 'open') {
      const openLeft = await Stage.countDocuments({ kind: 'open', _id: trusted({ $ne: stage._id }) });
      if (openLeft === 0) throw new AppError(409, 'The pipeline needs at least one open stage');
    }
    stage.kind = next;
  }
  await stage.save();
  sendSuccess(res, stage, 'Stage updated');
});

/** Body: { keys: [...] } — must be exactly the current set of stage keys. */
export const reorderStages = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const keys = (req.body as { keys?: unknown }).keys;
  const current = await listStages();
  if (
    !Array.isArray(keys) ||
    keys.length !== current.length ||
    new Set(keys).size !== keys.length ||
    !current.every((s) => keys.includes(s.key))
  ) {
    throw new AppError(400, 'keys must list every existing stage exactly once');
  }
  await Stage.bulkWrite(keys.map((k, i) => ({ updateOne: { filter: { key: k as string }, update: { $set: { order: i } } } })));
  sendSuccess(res, await listStages(), 'Stages reordered');
});

export const deleteStage = asyncHandler<AuthRequest>(async (req, res: Response) => {
  const stage = await Stage.findById(req.params['id']);
  if (!stage) throw new AppError(404, 'Stage not found');

  // Count trashed leads too: restoring one must not resurrect an invalid status.
  const inUse = await Lead.countDocuments({ status: stage.key });
  if (inUse > 0) {
    throw new AppError(409, `${inUse} lead${inUse === 1 ? ' is' : 's are'} in this stage. Move them to another stage first.`);
  }
  if (stage.kind === 'open' && (await Stage.countDocuments({ kind: 'open', _id: trusted({ $ne: stage._id }) })) === 0) {
    throw new AppError(409, 'The pipeline needs at least one open stage');
  }

  await stage.deleteOne();
  // Close the gap so `order` stays 0..n-1.
  const rest = await Stage.find().sort({ order: 1 });
  await Stage.bulkWrite(rest.map((s, i) => ({ updateOne: { filter: { _id: s._id }, update: { $set: { order: i } } } })));
  sendSuccess(res, null, 'Stage deleted');
});
