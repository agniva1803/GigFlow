import mongoose, { Schema, Document, Types } from 'mongoose';

export interface ITask extends Document {
  _id: Types.ObjectId;
  lead: Types.ObjectId;
  title: string;
  notes?: string;
  dueAt: Date;
  assignedTo: Types.ObjectId;
  createdBy: Types.ObjectId;
  completedAt?: Date | null;
  completedBy?: Types.ObjectId | null;
  /** Set when the task was created by approving an AI proposal. Unique: one approval can only ever make one task. */
  sourceAction?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const taskSchema = new Schema<ITask>(
  {
    lead: { type: Schema.Types.ObjectId, ref: 'Lead', required: true },
    title: { type: String, required: true, trim: true, minlength: 1, maxlength: 200 },
    notes: { type: String, trim: true, maxlength: 500 },
    dueAt: { type: Date, required: true },
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    completedAt: { type: Date, default: null },
    completedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    sourceAction: { type: Schema.Types.ObjectId, ref: 'PendingAction' },
  },
  { timestamps: true }
);

// "My open tasks, soonest due first" is the hot query; per-lead lists the second.
taskSchema.index({ assignedTo: 1, completedAt: 1, dueAt: 1 });
taskSchema.index({ lead: 1, dueAt: 1 });
// Exactly-once guarantee for approved AI proposals, independent of how atomic the claim step is.
taskSchema.index({ sourceAction: 1 }, { unique: true, sparse: true });

const Task = mongoose.model<ITask>('Task', taskSchema);
export default Task;
