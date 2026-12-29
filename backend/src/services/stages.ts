import Stage, { IStage, StageColor, StageKind } from '../models/Stage';
import { AppError } from '../utils/errors';

/**
 * The pipeline that existed before stages were configurable (New, Contacted,
 * Qualified, Lost) is preserved verbatim, so existing leads keep valid
 * statuses; "Won" is added so conversion can be measured.
 */
export const DEFAULT_STAGES: { key: string; label: string; color: StageColor; kind: StageKind }[] = [
  { key: 'New', label: 'New', color: 'blue', kind: 'open' },
  { key: 'Contacted', label: 'Contacted', color: 'amber', kind: 'open' },
  { key: 'Qualified', label: 'Qualified', color: 'green', kind: 'open' },
  { key: 'Won', label: 'Won', color: 'teal', kind: 'won' },
  { key: 'Lost', label: 'Lost', color: 'red', kind: 'lost' },
];

export const MAX_STAGES = 12;
export const STAGE_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,29}$/;

/** "Proposal sent!" -> "Proposalsent" — letters/digits/_/- only, must start with a letter. */
export const keyFromLabel = (label: string): string => {
  const cleaned = label.replace(/[^A-Za-z0-9_-]/g, '').replace(/^[^A-Za-z]+/, '');
  return cleaned.slice(0, 30);
};

/** Returns the stages in pipeline order, creating the defaults the first time. */
export const listStages = async (): Promise<IStage[]> => {
  let stages = await Stage.find().sort({ order: 1 });
  if (stages.length === 0) {
    try {
      await Stage.insertMany(DEFAULT_STAGES.map((s, i) => ({ ...s, order: i })), { ordered: false });
    } catch (err) {
      // A concurrent first request already inserted them (duplicate key): fine.
      if ((err as { code?: number }).code !== 11000 && !(err as { writeErrors?: unknown[] }).writeErrors) throw err;
    }
    stages = await Stage.find().sort({ order: 1 });
  }
  return stages;
};

export const stageKeys = async (): Promise<string[]> => (await listStages()).map((s) => s.key);

/** Throws a 400 unless `key` is a configured stage. */
export const assertStage = async (key: string): Promise<void> => {
  if (!(await stageKeys()).includes(key)) {
    throw new AppError(400, `Unknown stage "${key}"`);
  }
};

/** The stage new leads start in: the first open stage. */
export const defaultStageKey = async (): Promise<string> => {
  const stages = await listStages();
  return (stages.find((s) => s.kind === 'open') ?? stages[0]).key;
};
