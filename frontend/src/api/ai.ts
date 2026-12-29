import api from './axios';
import type { AiChatResult, AiHistoryTurn, AiPendingAction, AiStatus, ApiResponse } from '../types';

export const aiApi = {
  status: async () => (await api.get<ApiResponse<AiStatus>>('/ai/status')).data,
  chat: async (message: string, history: AiHistoryTurn[]) =>
    (await api.post<ApiResponse<AiChatResult>>('/ai/chat', { message, history }, { timeout: 120000 })).data,
  pending: async () => (await api.get<ApiResponse<AiPendingAction[]>>('/ai/actions/pending')).data,
  approve: async (id: string) =>
    (await api.post<ApiResponse<{ id: string; status: 'approved'; resultId: string }>>(`/ai/actions/${id}/approve`)).data,
  reject: async (id: string) => (await api.post<ApiResponse<{ id: string; status: 'rejected' }>>(`/ai/actions/${id}/reject`)).data,
};
