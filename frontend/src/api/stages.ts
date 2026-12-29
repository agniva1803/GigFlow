import api from './axios';
import type { ApiResponse, Stage, StageColor, StageKind } from '../types';

export interface StageInput {
  label: string;
  color: StageColor;
  kind: StageKind;
}

export const stagesApi = {
  list: async () => (await api.get<ApiResponse<Stage[]>>('/stages')).data,
  create: async (data: StageInput) => (await api.post<ApiResponse<Stage>>('/stages', data)).data,
  update: async (id: string, data: Partial<StageInput>) => (await api.put<ApiResponse<Stage>>(`/stages/${id}`, data)).data,
  reorder: async (keys: string[]) => (await api.put<ApiResponse<Stage[]>>('/stages/order', { keys })).data,
  remove: async (id: string) => (await api.delete<ApiResponse<null>>(`/stages/${id}`)).data,
};
