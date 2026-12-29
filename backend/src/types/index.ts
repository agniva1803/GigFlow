import { Request } from 'express';
import { Document, Types } from 'mongoose';

/** A configured stage key (see models/Stage). */
export type LeadStatus = string;
export type LeadSource = 'Website' | 'Instagram' | 'Referral';
export type UserRole = 'admin' | 'sales';

export interface IUser extends Document {
  _id: Types.ObjectId;
  name: string;
  email: string;
  password: string;
  role: UserRole;
  createdAt: Date;
  updatedAt: Date;
  comparePassword(candidatePassword: string): Promise<boolean>;
}

export interface ILead extends Document {
  _id: Types.ObjectId;
  name: string;
  email: string;
  status: LeadStatus;
  source: LeadSource;
  notes?: string;
  assignedTo?: Types.ObjectId | null;
  createdBy: Types.ObjectId;
  /** Soft delete marker: a lead with deletedAt set is in the trash, not removed. */
  stageEnteredAt?: Date;
  deletedAt?: Date | null;
  deletedBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthRequest extends Request {
  user?: {
    id: string;
    role: UserRole;
  };
}

export interface PaginationQuery {
  page?: string;
  limit?: string;
}

export interface LeadFilterQuery extends PaginationQuery {
  status?: LeadStatus;
  source?: LeadSource;
  search?: string;
  sort?: 'latest' | 'oldest';
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data?: T;
  errors?: unknown[];
  pagination?: PaginationMeta;
}

export interface JwtPayload {
  id: string;
  role: UserRole;
}

export type ActivityAction =
  | 'created'
  | 'status_changed'
  | 'assigned'
  | 'updated'
  | 'deleted'
  | 'restored'
  | 'note_added'
  | 'task_added'
  | 'task_completed';

export interface IActivity extends Document {
  _id: Types.ObjectId;
  lead: Types.ObjectId;
  actor: Types.ObjectId;
  action: ActivityAction;
  field?: string;
  fromValue?: string;
  toValue?: string;
  message: string;
  createdAt: Date;
}
