/**
 * Axios HTTP client with JWT token management and interceptors.
 */

import axios from 'axios';

const API_BASE_URL = '/api';

const client = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor: attach JWT token
client.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('access_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error),
);

const SKIP_REFRESH_PATHS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout'];

let refreshPromise = null;

function clearSessionAndRedirect() {
  localStorage.removeItem('access_token');
  localStorage.removeItem('refresh_token');
  localStorage.removeItem('user');
  window.location.href = '/login';
}

// Response interceptor: handle 401 and token refresh with single-flight lock
client.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const isAuthEndpoint = SKIP_REFRESH_PATHS.some((path) => originalRequest?.url?.includes(path));

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !isAuthEndpoint
    ) {
      originalRequest._retry = true;

      const refreshToken = localStorage.getItem('refresh_token');
      if (!refreshToken) {
        clearSessionAndRedirect();
        return Promise.reject(error);
      }

      try {
        if (!refreshPromise) {
          refreshPromise = axios
            .post(`${API_BASE_URL}/auth/refresh`, {
              refresh_token: refreshToken,
            })
            .then((response) => {
              const { access_token, refresh_token } = response.data;
              localStorage.setItem('access_token', access_token);
              localStorage.setItem('refresh_token', refresh_token);
              return access_token;
            })
            .finally(() => {
              refreshPromise = null;
            });
        }

        const newAccessToken = await refreshPromise;
        originalRequest.headers = originalRequest.headers || {};
        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        return client(originalRequest);
      } catch (refreshError) {
        clearSessionAndRedirect();
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  },
);

export default client;

// Auth API
export const authAPI = {
  register: (data) => client.post('/auth/register', data),
  login: (data) => client.post('/auth/login', data),
  refresh: (refreshToken) => client.post('/auth/refresh', { refresh_token: refreshToken }),
  logout: (token) =>
    client.post(
      '/auth/logout',
      null,
      token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
    ),
  getProfile: () => client.get('/auth/me'),
};

// Connections API
export const connectionsAPI = {
  list: () => client.get('/connections'),
  create: (data) => client.post('/connections', data),
  get: (id) => client.get(`/connections/${id}`),
  update: (id, data) => client.put(`/connections/${id}`, data),
  delete: (id) => client.delete(`/connections/${id}`),
  test: (id) => client.post(`/connections/${id}/test`),
};

// Discovery API
export const discoveryAPI = {
  getSchemas: (connId) => client.get(`/discovery/${connId}/schemas`),
  getTables: (connId, schema) => client.get(`/discovery/${connId}/tables`, { params: { schema } }),
  getColumns: (connId, table, schema, signal) =>
    client.get(`/discovery/${connId}/tables/${table}/columns`, { params: { schema }, signal }),
  previewData: (connId, table, params, signal) =>
    client.get(`/discovery/${connId}/tables/${table}/preview`, { params, signal }),
  getRowCount: (connId, table, schema) =>
    client.get(`/discovery/${connId}/tables/${table}/count`, { params: { schema } }),
};

// Transfers API
export const transfersAPI = {
  create: (data) => client.post('/transfers', data),
  list: (params, signal) => client.get('/transfers', { params, signal }),
  get: (id, signal) => client.get(`/transfers/${id}`, { signal }),
  getLogs: (id, signal) => client.get(`/transfers/${id}/logs`, { signal }),
  cancel: (id) => client.post(`/transfers/${id}/cancel`),
  delete: (id) => client.delete(`/transfers/${id}`),
};

// Monitoring API
export const monitoringAPI = {
  getDashboard: () => client.get('/monitoring/dashboard'),
  getConnectionStatuses: () => client.get('/monitoring/connections/status'),
  getActivity: (limit) => client.get('/monitoring/activity', { params: { limit } }),
  getMetrics: () => client.get('/monitoring/metrics'),
};

// Admin API (requires the admin role)
export const adminAPI = {
  listUsers: (params) => client.get('/admin/users', { params }),
  updateUser: (id, data) => client.patch(`/admin/users/${id}`, data),
  revokeSessions: (id) => client.post(`/admin/users/${id}/revoke-sessions`),
};
