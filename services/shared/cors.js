// =====================================================================
// CORS allow-list — shared by every service (Team 02)
//
// The frontend (http://localhost:5500, later the Cloudflare Pages URL) and the APIs
// (ports 3001–3003, later API Gateway) are different "origins", so the browser blocks
// the response unless the API says that origin is allowed.
//
// Allowed origins come from ALLOWED_ORIGINS (comma-separated), read on every request so
// the Secrets Manager loader can set it at Lambda start-up.
//   app.use(cors());   // first middleware in app.js
// An origin that is NOT on the list simply gets no CORS headers → the browser blocks it.
// =====================================================================

const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
const ALLOWED_HEADERS = 'Content-Type, Authorization, X-Turnstile-Token';

function allowedOrigins() {
  return (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

function cors() {
  return function corsMiddleware(req, res, next) {
    const origin = req.headers.origin;
    if (origin && allowedOrigins().includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin'); // caches must not reuse this answer for another origin
    }
    // Preflight: the browser asks "may I send this method/header?" before the real request.
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS);
      res.setHeader('Access-Control-Allow-Headers', ALLOWED_HEADERS);
      res.setHeader('Access-Control-Max-Age', '600'); // browser may remember this for 10 minutes
      return res.status(200).end();
    }
    return next();
  };
}

module.exports = { cors };
