import api from './axios';
import type { ApiResponse, Assignee } from '../types';

export const usersApi = {
  /** People the signed-in user may assign leads to (everyone for an admin, just themselves for a sales user). */
  listAssignable: async () => (await api.get<ApiResponse<Assignee[]>>('/users')).data,
};
