// =====================================================================
// Repair status workflow — the ONE place these rules live (Team 02)
// Used by orders-service (PATCH status, quotes), portal-service (quote decision)
// and technicians-service (active jobs). Never copy these rules into a service.
//
// Main path:  received → diagnosing → awaiting_approval → in_repair → ready_for_pickup → collected
// Side exits: returned_unrepaired (from diagnosing or awaiting_approval)
//             cancelled           (from received or diagnosing)
// Anything else → 400 INVALID_TRANSITION.
// =====================================================================
const { invalidTransition, badRequest } = require('./errors');

const STATUSES = Object.freeze([
  'received',
  'diagnosing',
  'awaiting_approval',
  'in_repair',
  'ready_for_pickup',
  'collected',
  'returned_unrepaired',
  'cancelled',
]);

// from-status → the statuses it may move to.
const TRANSITIONS = Object.freeze({
  received: Object.freeze(['diagnosing', 'cancelled']),
  diagnosing: Object.freeze(['awaiting_approval', 'returned_unrepaired', 'cancelled']),
  awaiting_approval: Object.freeze(['in_repair', 'returned_unrepaired']),
  in_repair: Object.freeze(['ready_for_pickup']),
  ready_for_pickup: Object.freeze(['collected']),
  collected: Object.freeze([]),
  returned_unrepaired: Object.freeze([]),
  cancelled: Object.freeze([]),
});

// Finished orders: never overdue, and not counted as a technician's "active job".
const CLOSED_STATUSES = Object.freeze(['collected', 'returned_unrepaired', 'cancelled']);

const isValidStatus = (status) => STATUSES.includes(status);

/** Can an order move from `from` to `to`? Unknown statuses → false. */
function isAllowed(from, to) {
  return isValidStatus(from) && TRANSITIONS[from].includes(to);
}

/** The statuses an order in `from` may move to next (copy, safe to change). Unknown → []. */
function nextStatuses(from) {
  return isValidStatus(from) ? [...TRANSITIONS[from]] : [];
}

/** True for collected / returned_unrepaired / cancelled. */
const isClosed = (status) => CLOSED_STATUSES.includes(status);

/**
 * Throw the right 400 if a move isn't allowed — call this before any UPDATE.
 *   assertTransition(order.status, newStatus);
 */
function assertTransition(from, to) {
  if (!isValidStatus(to)) {
    throw badRequest(`Status must be one of: ${STATUSES.join(', ')}.`, 'status');
  }
  if (!isAllowed(from, to)) throw invalidTransition(from, to);
}

module.exports = { STATUSES, TRANSITIONS, CLOSED_STATUSES, isValidStatus, isAllowed, nextStatuses, isClosed, assertTransition };
