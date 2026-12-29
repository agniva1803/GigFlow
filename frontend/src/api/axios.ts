import axios from 'axios';
import { COOKIE_MODE } from '../lib/authMode';

const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:5000/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  // Cookie mode: let the browser attach the HttpOnly session cookie. Token mode does not need it.
  withCredentials: COOKIE_MODE,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor: token mode attaches the bearer token. In cookie mode there is no token in script reach.
api.interceptors.request.use((config) => {
  if (!COOKIE_MODE) {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

// Response interceptor — handle auth errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    // A 401 from the login/register call itself means "wrong credentials", not "your session ended".
    // Redirecting there reloads the page and wipes the error message the user needs to see.
    const url: string = error.config?.url ?? '';
    const isCredentialCheck = /^\/?auth\/(login|register)\b/.test(url);
    if (error.response?.status === 401 && !isCredentialCheck) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      if (window.location.pathname !== '/login') window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

export default api;
