import api from './axios';
import type { ApiResponse } from '../types';

export interface SampleStatus { enabled: boolean; loaded: number }
export interface SampleCounts { leads: number; tasks: number; activities: number; trashed: number }

export const sampleDataApi = {
  status: async () => (await api.get<ApiResponse<SampleStatus>>('/sample-data')).data,
  load: async () => (await api.post<ApiResponse<SampleCounts>>('/sample-data')).data,
  remove: async () => (await api.delete<ApiResponse<SampleCounts>>('/sample-data')).data,
};
