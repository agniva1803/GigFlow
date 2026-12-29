import request from 'supertest';
import User from '../models/User';
import { generateToken } from '../utils/jwt';
import { app } from './testApp';

export interface TestUser {
  id: string;
  token: string;
  email: string;
}

let counter = 0;

/** Creates a user straight in the DB (bypassing public registration, which only makes sales users). */
export const makeUser = async (role: 'admin' | 'sales', name = `${role}-${++counter}`): Promise<TestUser> => {
  const email = `${name.toLowerCase().replace(/\s+/g, '.')}-${counter}@example.com`;
  const user = await User.create({ name, email, password: 'password1', role });
  return { id: user._id.toString(), token: generateToken(user._id.toString(), role), email };
};

export const auth = (u: TestUser) => ({ Authorization: `Bearer ${u.token}` });

export const postLead = (u: TestUser, body: Record<string, unknown> = {}) =>
  request(app)
    .post('/api/leads')
    .set(auth(u))
    .send({ name: 'Test Lead', email: 'lead@example.com', source: 'Website', ...body });

export const getLeadsAs = (u: TestUser, qs = '') => request(app).get(`/api/leads${qs}`).set(auth(u));
export const putLead = (u: TestUser, id: string, body: Record<string, unknown>) =>
  request(app).put(`/api/leads/${id}`).set(auth(u)).send(body);
export const delLead = (u: TestUser, id: string) => request(app).delete(`/api/leads/${id}`).set(auth(u));
export const restoreLead = (u: TestUser, id: string) => request(app).post(`/api/leads/${id}/restore`).set(auth(u));
export const getLead = (u: TestUser, id: string) => request(app).get(`/api/leads/${id}`).set(auth(u));
export const getActivity = (u: TestUser, id: string) => request(app).get(`/api/leads/${id}/activity`).set(auth(u));

export const iso = (offsetHours: number): string => new Date(Date.now() + offsetHours * 3600 * 1000).toISOString();
export const addTask = (u: TestUser, leadId: string, body: Record<string, unknown> = {}) =>
  request(app)
    .post(`/api/leads/${leadId}/tasks`)
    .set(auth(u))
    .send({ title: 'Call back', dueAt: iso(24), ...body });
export const listTasks = (u: TestUser, qs = '') => request(app).get(`/api/tasks${qs}`).set(auth(u));
