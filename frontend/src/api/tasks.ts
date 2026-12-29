import api from './axios';
import type { ApiResponse, Task, TaskState, TaskSummary } from '../types';

export interface TaskListParams {
  state: TaskState;
  scope?: 'mine' | 'all';
  dayStart: string;
  dayEnd: string;
}

export interface TaskInput {
  title: string;
  dueAt: string;
  notes?: string;
}

export const tasksApi = {
  list: async (p: TaskListParams) =>
    (await api.get<ApiResponse<Task[]>>('/tasks', { params: { ...p, limit: 200 } })).data,
  summary: async (dayEnd: string) =>
    (await api.get<ApiResponse<TaskSummary>>('/tasks/summary', { params: { dayEnd } })).data,
  forLead: async (leadId: string) => (await api.get<ApiResponse<Task[]>>(`/leads/${leadId}/tasks`)).data,
  create: async (leadId: string, data: TaskInput) =>
    (await api.post<ApiResponse<Task>>(`/leads/${leadId}/tasks`, data)).data,
  complete: async (id: string) => (await api.post<ApiResponse<Task>>(`/tasks/${id}/complete`)).data,
  reopen: async (id: string) => (await api.post<ApiResponse<Task>>(`/tasks/${id}/reopen`)).data,
  remove: async (id: string) => (await api.delete<ApiResponse<null>>(`/tasks/${id}`)).data,
};
