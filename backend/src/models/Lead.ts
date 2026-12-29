import mongoose, { Schema } from 'mongoose';
import { ILead, LeadSource } from '../types';

const leadSchema = new Schema<ILead>(
  {
    name: {
      type: String,
      required: [true, 'Lead name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters'],
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please enter a valid email'],
    },
    // A Stage.key. Validated against the configured stages in the controllers
    // (it cannot be a static enum now that stages are configurable).
    status: {
      type: String,
      default: 'New',
      trim: true,
      maxlength: 30,
    },
    // When the lead entered its current stage — the basis of "lead ageing".
    // Documents created before this field existed fall back to createdAt.
    stageEnteredAt: { type: Date, default: Date.now },
    source: {
      type: String,
      enum: ['Website', 'Instagram', 'Referral'] as LeadSource[],
      required: [true, 'Lead source is required'],
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [500, 'Notes cannot exceed 500 characters'],
    },
    assignedTo: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    // Soft delete. The row (and its Activity history) is kept so the audit
    // trail survives deletion and a lead can be restored.
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  {
    timestamps: true,
  }
);

// Indexes mirror the real access patterns (see policies/leadAccess.ts):
// a sales rep lists "my created" or "assigned to me" leads, newest first,
// always with deletedAt = null; admins list everything. Search uses an
// escaped case-insensitive regex, which a text index cannot serve, so no
// text index is kept (it only cost write throughput).
leadSchema.index({ createdBy: 1, deletedAt: 1, createdAt: -1 });
leadSchema.index({ assignedTo: 1, deletedAt: 1, createdAt: -1 });
leadSchema.index({ deletedAt: 1, createdAt: -1 });

// Moving a lead to a different stage restarts its stage clock. Other edits do not.
leadSchema.pre('save', function () {
  if (!this.isNew && this.isModified('status')) this.stageEnteredAt = new Date();
});

const Lead = mongoose.model<ILead>('Lead', leadSchema);

export default Lead;
