import api from './axios';
import type { AnalyticsOverview, ApiResponse, TeamAnalytics } from '../types';

export const analyticsApi = {
  overview: async () => (await api.get<ApiResponse<AnalyticsOverview>>('/analytics/overview')).data,
  team: async () => (await api.get<ApiResponse<TeamAnalytics>>('/analytics/team')).data,
};
