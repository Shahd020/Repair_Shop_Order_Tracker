// =====================================================================
// Role checks — shared by every service (Team 02)
// Use AFTER requireAuth (it needs req.user):
//   router.get('/', requireAuth, requireRole('admin', 'technician'), asyncHandler(controller.list));
//   router.post('/', requireAuth, requireRole('admin'), ...);
// Logged in but wrong role → 403. Not logged in → 401.
// =====================================================================
const { unauthorized, forbidden } = require('./errors');

const ROLES = Object.freeze({ ADMIN: 'admin', TECHNICIAN: 'technician' });
const ALL_ROLES = Object.values(ROLES);

/** Build a middleware that lets only the given roles through. */
function requireRole(...allowed) {
  // Checked once when the route is set up: a typo like 'admn' stops the service starting,
  // instead of silently locking everyone out.
  for (const role of allowed) {
    if (!ALL_ROLES.includes(role)) throw new Error(`requireRole: unknown role "${role}"`);
  }
  if (allowed.length === 0) throw new Error('requireRole: give at least one role');

  return function roleCheck(req, res, next) {
    if (!req.user) return next(unauthorized('Please log in to continue.'));
    if (!allowed.includes(req.user.role)) {
      return next(forbidden(`Only ${allowed.join(' or ')} accounts can do this.`));
    }
    return next();
  };
}

module.exports = { ROLES, requireRole };
