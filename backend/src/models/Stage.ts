import mongoose, { Schema, Document } from 'mongoose';

export const STAGE_COLORS = ['slate', 'blue', 'amber', 'green', 'purple', 'red', 'teal', 'pink'] as const;
export type StageColor = (typeof STAGE_COLORS)[number];
/** open = still being worked; won/lost = terminal outcomes used by conversion metrics. */
export type StageKind = 'open' | 'won' | 'lost';

export interface IStage extends Document {
  /** The value stored in `Lead.status`. Immutable once created. */
  key: string;
  label: string;
  order: number;
  color: StageColor;
  kind: StageKind;
}

const stageSchema = new Schema<IStage>(
  {
    key: { type: String, required: true, unique: true, immutable: true },
    label: { type: String, required: true, trim: true, minlength: 1, maxlength: 30 },
    order: { type: Number, required: true },
    color: { type: String, enum: STAGE_COLORS, default: 'slate' },
    kind: { type: String, enum: ['open', 'won', 'lost'], default: 'open' },
  },
  { timestamps: true }
);

stageSchema.index({ order: 1 });

const Stage = mongoose.model<IStage>('Stage', stageSchema);
export default Stage;
