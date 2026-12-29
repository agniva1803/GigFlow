import mongoose, { Schema, Document, Types } from 'mongoose';

export type AiOutcome = 'ok' | 'max_steps' | 'timeout' | 'error' | 'max_tokens';

/** One row per copilot request: tokens, tools used and an optional cost estimate. No message text is stored. */
export interface IAiUsage extends Document {
  user: Types.ObjectId;
  llmModel: string;
  inputTokens: number;
  outputTokens: number;
  steps: number;
  tools: string[];
  costUsd?: number;
  durationMs: number;
  outcome: AiOutcome;
  createdAt: Date;
}

const aiUsageSchema = new Schema<IAiUsage>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    llmModel: { type: String, required: true },
    inputTokens: { type: Number, required: true, min: 0 },
    outputTokens: { type: Number, required: true, min: 0 },
    steps: { type: Number, required: true, min: 0 },
    tools: { type: [String], default: [] },
    costUsd: { type: Number, min: 0 },
    durationMs: { type: Number, required: true, min: 0 },
    outcome: { type: String, enum: ['ok', 'max_steps', 'timeout', 'error', 'max_tokens'], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

aiUsageSchema.index({ user: 1, createdAt: -1 });

export default mongoose.model<IAiUsage>('AiUsage', aiUsageSchema);
