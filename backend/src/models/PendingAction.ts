import mongoose, { Schema, Document, Types } from 'mongoose';

export type PendingStatus = 'pending' | 'approved' | 'rejected' | 'failed';

/**
 * A write the AI copilot PROPOSED but has not performed. It only runs when the
 * same person who was chatting approves it, and it is then executed through the
 * normal service layer with that person's permissions — never "as the AI".
 */
export interface IPendingAction extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  tool: string;
  /** Validated tool input, stored server-side so approval cannot be steered by the client. */
  input: Record<string, unknown>;
  /** Human-readable description composed by the SERVER from the validated input (not model-written). */
  summary: string;
  lead: Types.ObjectId;
  status: PendingStatus;
  expiresAt: Date;
  decidedAt?: Date;
  error?: string;
  resultId?: Types.ObjectId;
  createdAt: Date;
}

const pendingActionSchema = new Schema<IPendingAction>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    tool: { type: String, required: true, maxlength: 60 },
    input: { type: Schema.Types.Mixed, required: true },
    summary: { type: String, required: true, maxlength: 500 },
    lead: { type: Schema.Types.ObjectId, ref: 'Lead', required: true },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'failed'], default: 'pending' },
    expiresAt: { type: Date, required: true },
    decidedAt: { type: Date },
    error: { type: String, maxlength: 300 },
    resultId: { type: Schema.Types.ObjectId },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

pendingActionSchema.index({ user: 1, status: 1, createdAt: -1 });

export default mongoose.model<IPendingAction>('PendingAction', pendingActionSchema);
