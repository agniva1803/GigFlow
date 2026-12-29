import api from './axios';
import type { AnalyticsOverview, ApiResponse, PrioritiesResponse, ScoredLead, TeamAnalytics } from '../types';

export const analyticsApi = {
  overview: async () => (await api.get<ApiResponse<AnalyticsOverview>>('/analytics/overview')).data,
  priorities: async (limit = 5) => (await api.get<ApiResponse<PrioritiesResponse>>('/analytics/priorities', { params: { limit } })).data,
  leadScore: async (leadId: string) => (await api.get<ApiResponse<ScoredLead>>(`/leads/${leadId}/score`)).data,
  team: async () => (await api.get<ApiResponse<TeamAnalytics>>('/analytics/team')).data,
};
