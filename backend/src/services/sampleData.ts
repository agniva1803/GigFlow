import { Types, trusted } from 'mongoose';
import Lead from '../models/Lead';
import Task from '../models/Task';
import Activity from '../models/Activity';
import { AppError } from '../utils/errors';
import { buildDemoDataset } from '../utils/demoData';
import { insertDemoRows, resolveDemoStages } from '../utils/demoSeed';

/**
 * Example data a signed-in user can load into THEIR OWN workspace to explore every screen.
 *
 * Sample leads are recognised by a reserved e-mail domain (`.example` is reserved by RFC 2606 and can never be a
 * real address) plus `createdBy` = the user. Removing sample data therefore deletes exactly those leads, and the
 * tasks and activity attached to them, and never touches anything else.
 */
export const SAMPLE_EMAIL_DOMAIN = 'sample.gigflow.example';

const sampleLeadFilter = (userId: string) => ({
  createdBy: new Types.ObjectId(userId),
  email: new RegExp(`@${SAMPLE_EMAIL_DOMAIN.replace(/\./g, '\\.')}$`, 'i'),
});

export const countSampleLeads = (userId: string): Promise<number> => Lead.countDocuments(sampleLeadFilter(userId));

export interface SampleCounts { leads: number; tasks: number; activities: number; trashed: number }

export const loadSampleData = async (userId: string, now: Date = new Date()): Promise<SampleCounts> => {
  if ((await countSampleLeads(userId)) > 0) {
    throw new AppError(409, 'Sample data is already loaded. Remove it first to load it again.');
  }
  let stageKey;
  try {
    stageKey = await resolveDemoStages();
  } catch (e) {
    throw new AppError(409, e instanceof Error ? e.message : 'The pipeline cannot hold sample data.');
  }

  const data = buildDemoDataset(now);
  const me = new Types.ObjectId(userId);
  // Every person in the example dataset becomes the signed-in user, so the sample belongs to them alone.
  const userMap = new Map(data.users.map((u) => [u.key, me] as const));
  return insertDemoRows(data, userMap, stageKey, now, SAMPLE_EMAIL_DOMAIN);
};

export const removeSampleData = async (userId: string): Promise<SampleCounts> => {
  const leadIds = (await Lead.find(sampleLeadFilter(userId)).select('_id deletedAt').lean()).map((l) => ({ id: l._id, trashed: !!l.deletedAt }));
  const ids = leadIds.map((l) => l.id);
  if (ids.length === 0) return { leads: 0, tasks: 0, activities: 0, trashed: 0 };
  const [activities, tasks, leads] = await Promise.all([
    Activity.deleteMany({ lead: trusted({ $in: ids }) }),
    Task.deleteMany({ lead: trusted({ $in: ids }) }),
    Lead.deleteMany({ _id: trusted({ $in: ids }) }),
  ]);
  return { leads: leads.deletedCount, tasks: tasks.deletedCount, activities: activities.deletedCount, trashed: leadIds.filter((l) => l.trashed).length };
};
