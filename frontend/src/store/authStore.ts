import { create } from 'zustand';
import api from '../api/axios';
import { COOKIE_MODE } from '../lib/authMode';
import type { User } from '../types';

interface AuthState {
  user: User | null;
  /** Always null in cookie mode: the token lives in an HttpOnly cookie that scripts cannot read. */
  token: string | null;
  isAuthenticated: boolean;
  setAuth: (user: User, token: string) => void;
  logout: () => void;
}

// A corrupt or unavailable localStorage must not stop the app from booting: treat it as signed out.
// Cookie mode keeps only the profile (name, role) as a display hint; if the cookie has expired, the first
// API call returns 401 and the response interceptor signs the person out.
const readStored = (): { user: User | null; token: string | null } => {
  try {
    const rawUser = localStorage.getItem('user');
    const user = rawUser ? (JSON.parse(rawUser) as User) : null;
    if (COOKIE_MODE) {
      localStorage.removeItem('token'); // a token left over from before the switch must not linger
      return { user, token: null };
    }
    const token = localStorage.getItem('token');
    return user && token ? { user, token } : { user: null, token: null };
  } catch {
    return { user: null, token: null };
  }
};
const stored = readStored();

export const useAuthStore = create<AuthState>((set) => ({
  user: stored.user,
  token: stored.token,
  isAuthenticated: COOKIE_MODE ? !!stored.user : !!stored.token,

  setAuth: (user: User, token: string) => {
    localStorage.setItem('user', JSON.stringify(user));
    if (COOKIE_MODE) {
      set({ user, token: null, isAuthenticated: true });
      return;
    }
    localStorage.setItem('token', token);
    set({ user, token, isAuthenticated: true });
  },

  logout: () => {
    localStorage.removeItem('user');
    localStorage.removeItem('token');
    // Cookie mode: ask the server to clear the cookie. Best effort; the screen signs out either way.
    if (COOKIE_MODE) void api.post('/auth/logout').catch(() => undefined);
    set({ user: null, token: null, isAuthenticated: false });
  },
}));
