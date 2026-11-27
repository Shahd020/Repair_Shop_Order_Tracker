// =====================================================================
// Frontend settings — the ONLY values that differ between local and deployed (Team 02)
// No secrets here: everything in the frontend is visible to anyone.
// =====================================================================

/** True when the page is served from this computer (e.g. http://localhost:5500). */
export const IS_LOCAL = ['localhost', '127.0.0.1'].includes(window.location.hostname);

/**
 * Locally there is no API Gateway: each service runs on its own port,
 * so the first part of the path decides where the request goes.
 */
const LOCAL_SERVICES = {
  '/api/auth': 'http://localhost:3001',          // orders-service      (Service 1)
  '/api/orders': 'http://localhost:3001',
  '/api/tracking': 'http://localhost:3002',      // portal-service      (Service 2)
  '/api/notifications': 'http://localhost:3002',
  '/api/technicians': 'http://localhost:3003',   // technicians-service (Service 3)
  '/api/assignments': 'http://localhost:3003',
};

/**
 * THE ONE SWITCH between local and gateway (no trailing slash):
 *   ''  → local mode: each service on its own port (table above). Default.
 *   a URL → EVERY /api/* call goes to that one host, e.g.
 *     the API Gateway on Floci (copy it from infra/.api-url):
 *       'http://localhost:4566/restapis/<apiId>/$default/_user_request_'
 *     or the Cloudflare Tunnel URL in front of it (deployed site):
 *       'https://<random-words>.trycloudflare.com'
 * A Quick Tunnel gets a NEW random URL every time it starts: update this line and redeploy.
 */
export const API_BASE_URL = '';

/** Full URL for an API path, e.g. apiUrl('/api/orders?status=received'). */
export function apiUrl(path) {
  if (API_BASE_URL) return API_BASE_URL + path;
  if (!IS_LOCAL) throw new Error('config.js: set API_BASE_URL to the tunnel URL for the deployed site');
  const prefix = Object.keys(LOCAL_SERVICES).find((p) => path === p || path.startsWith(`${p}/`) || path.startsWith(`${p}?`));
  if (!prefix) throw new Error(`config.js: no local service for ${path}`);
  return LOCAL_SERVICES[prefix] + path;
}

/** Cloudflare Turnstile SITE key (public by design). Locally: Cloudflare's test key that always passes. */
export const TURNSTILE_SITE_KEY = IS_LOCAL ? '1x00000000000000000000AA' : 'REPLACE-WITH-REAL-SITE-KEY';

/** Where staff are sent when they are not logged in or their session expired. */
export const LOGIN_PAGE = '/index.html';

/** Give up on a request after this long (ms) and show an error instead of spinning forever. */
export const REQUEST_TIMEOUT_MS = 15000;
