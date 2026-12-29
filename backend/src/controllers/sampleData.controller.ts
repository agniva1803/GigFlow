import { AuthRequest } from '../types';
import { sendSuccess } from '../utils/response';
import { AppError, asyncHandler } from '../utils/errors';
import { countSampleLeads, loadSampleData, removeSampleData } from '../services/sampleData';

const userId = (req: AuthRequest): string => {
  if (!req.user) throw new AppError(401, 'Authentication required');
  return req.user.id;
};

/** GET /api/sample-data: is the feature on, and does this user have sample leads right now? */
export const sampleStatus = (enabled: boolean) =>
  asyncHandler<AuthRequest>(async (req, res) => {
    const loaded = await countSampleLeads(userId(req));
    sendSuccess(res, { enabled, loaded }, 'Sample data status fetched');
  });

export const loadSample = asyncHandler<AuthRequest>(async (req, res) => {
  const created = await loadSampleData(userId(req));
  sendSuccess(res, created, 'Sample data loaded', 201);
});

export const removeSample = asyncHandler<AuthRequest>(async (req, res) => {
  const removed = await removeSampleData(userId(req));
  sendSuccess(res, removed, 'Sample data removed');
});
