import User from '../models/User';
import { sendEmail, buildLeadAssignedEmail, buildStatusChangedEmail } from '../utils/email';

interface Change {
  field: string;
  fromValue: string;
  toValue: string;
}

interface NotifyParams {
  leadName: string;
  /** Who made the change. */
  actorId: string;
  /** Current assignee after the change (if any). */
  assigneeId?: string;
  changes: Change[];
}

/**
 * Sends the two notifications a sales rep cares about: "you were assigned a
 * lead" and "a lead assigned to you changed status". Nobody is emailed about
 * their own action. Never throws: notification failure must not fail a write.
 */
export const notifyLeadChanges = async ({ leadName, actorId, assigneeId, changes }: NotifyParams): Promise<void> => {
  try {
    if (!assigneeId || assigneeId === actorId) return;

    const assignee = await User.findById(assigneeId).select('email');
    if (!assignee) return;

    const assignmentChange = changes.find((c) => c.field === 'assignedTo');
    const statusChange = changes.find((c) => c.field === 'status');

    if (assignmentChange) {
      const assigner = await User.findById(actorId).select('name');
      const { subject, html } = buildLeadAssignedEmail(leadName, assigner?.name ?? 'A teammate');
      await sendEmail({ to: assignee.email, subject, html });
    }
    if (statusChange) {
      const { subject, html } = buildStatusChangedEmail(leadName, statusChange.fromValue, statusChange.toValue);
      await sendEmail({ to: assignee.email, subject, html });
    }
  } catch (error) {
    console.error('Lead notification failed (non-fatal):', error);
  }
};
