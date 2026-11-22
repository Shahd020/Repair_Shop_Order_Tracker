// =====================================================================
// The ONE way the frontend talks to the backend (Team 02)
//
//   import { api } from '../js/api.js';
//   import { showApiError, toast, withLoading } from '../js/ui.js';
//
//   try {
//     const order = await api.post('/api/orders', { deviceType: 'Phone', ... });
//     toast(`Order ${order.trackingCode} created`);
//   } catch (err) {
//     showApiError(err, { form });   // err is an ApiError: { status, code, message, field }
//   }
//
// - Sends and receives JSON.
// - Adds "Authorization: Bearer <token>" when a staff member is logged in.
// - Error responses { "error": { code, message, field } } become an ApiError.
// - Network down / timeout → ApiError with status 0 and a friendly message.
// - A 401 on a request that carried a token = session expired → token cleared, go to login.
// =====================================================================
import { apiUrl, LOGIN_PAGE, REQUEST_TIMEOUT_MS } from './config.js';

const TOKEN_KEY = 'rs.token';
const USER_KEY = 'rs.user';

/** Error thrown by every api.* call. Same fields ui.js showApiError() reads. */
export class ApiError extends Error {
  constructor(status, code, message, field) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (field) this.field = field;
  }
}

// ---------- Login session (staff only) ----------
// sessionStorage: kept while the tab is open, cleared when it closes — a shared
// workshop computer doesn't stay logged in overnight.

/** Save the token + user returned by POST /api/auth/login. */
export function saveSession(token, user) {
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
}
export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}
/** { id, name, role } or null. For display only — the SERVER decides what a user may do. */
export function getUser() {
  try {
    return JSON.parse(sessionStorage.getItem(USER_KEY));
  } catch {
    return null;
  }
}
export function clearSession() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
}

// ---------- Requests ----------

const FALLBACK_MESSAGES = {
  400: 'Please check the details and try again.',
  401: 'Please log in to continue.',
  403: "You don't have permission to do this.",
  404: 'Not found.',
  409: "That can't be done right now.",
  415: 'Unsupported request.',
  429: 'Too many attempts. Please wait a minute and try again.',
};

/**
 * Send a request. Returns the parsed JSON body (null if the response has no body).
 * options: body (sent as JSON), headers (extra, e.g. X-Turnstile-Token), auth (default true).
 */
export async function request(method, path, { body, headers = {}, auth = true } = {}) {
  const finalHeaders = { Accept: 'application/json', ...headers };
  if (body !== undefined) finalHeaders['Content-Type'] = 'application/json';
  const token = auth ? getToken() : null;
  if (token) finalHeaders.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(apiUrl(path), {
      method,
      headers: finalHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new ApiError(0, 'TIMEOUT', 'The server took too long to answer. Please try again.');
    }
    throw new ApiError(0, 'NETWORK_ERROR', "Can't reach the server. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
  }

  // Read the body as text first: an empty body or an HTML error page must not crash JSON parsing.
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (response.ok) return data;

  if (response.status === 401 && token) {
    // We sent a token and it was refused → it expired or is invalid. Start again at login.
    clearSession();
    window.location.assign(`${LOGIN_PAGE}?expired=1`);
  }

  const e = data && data.error;
  if (e && e.message) throw new ApiError(response.status, e.code || 'ERROR', e.message, e.field);
  throw new ApiError(
    response.status,
    response.status >= 500 ? 'INTERNAL_ERROR' : 'ERROR',
    FALLBACK_MESSAGES[response.status] || 'Something went wrong on our side. Please try again.',
  );
}

/** Shortcuts: api.get(path), api.post(path, body), api.patch(path, body), ... */
export const api = {
  get: (path, options) => request('GET', path, options),
  post: (path, body, options) => request('POST', path, { ...options, body }),
  put: (path, body, options) => request('PUT', path, { ...options, body }),
  patch: (path, body, options) => request('PATCH', path, { ...options, body }),
  delete: (path, options) => request('DELETE', path, options),
};
