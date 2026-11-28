// Which status moves staff may make with the status BUTTONS (PATCH /api/orders/:id/status).
// The full list of legal moves lives in services/shared/statusRules.js; this file only
// removes the moves that happen somewhere else:
//   diagnosing -> awaiting_approval              only by creating a quote (POST /api/orders/:id/quote)
//   awaiting_approval -> in_repair / returned_unrepaired   only by the CUSTOMER in the portal (Service 2)
const { nextStatuses } = require('../../shared/statusRules');

const NOT_BY_BUTTON = {
  diagnosing: ['awaiting_approval'],
  awaiting_approval: ['in_repair', 'returned_unrepaired'],
};

/** Statuses staff can choose next for an order in `status` (what the detail page shows as buttons). */
function manualNextStatuses(status) {
  const blocked = NOT_BY_BUTTON[status] || [];
  return nextStatuses(status).filter((next) => !blocked.includes(next));
}

/** Why a legal move isn't available as a button (used by PATCH for a clear 409 message), or null. */
function whyNotManual(from, to) {
  if (from === 'diagnosing' && to === 'awaiting_approval') {
    return 'Create a quote to send the order for approval.';
  }
  if (from === 'awaiting_approval') {
    return 'The customer approves or rejects the quote in the tracking portal.';
  }
  return null;
}

module.exports = { manualNextStatuses, whyNotManual, NOT_BY_BUTTON };
