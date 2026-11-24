// =====================================================================
// Change a repair order's status — the ONE way every service does it (Team 02)
// Used by orders-service (PATCH /api/orders/:id/status, creating a quote) and
// portal-service (customer approves/rejects the quote).
//
// In ONE transaction:
//   1. lock the order row (SELECT … FOR UPDATE) so two people can't change it at once
//   2. check the move with statusRules.js           → 400 INVALID_TRANSITION if not allowed
//   3. update repair_orders.status (+ collected_at when it becomes "collected")
//   4. insert the status_history row (changed_by = user id, or NULL for the customer)
// Any error → ROLLBACK, nothing is saved.
//
// After it returns, publish the event (events.js) — AFTER the commit, never inside it.
//
//   // simple: its own transaction
//   const change = await applyStatusChange({ orderId: 3, toStatus: 'in_repair', changedBy: null });
//
//   // with more work in the SAME transaction (e.g. Engy's quote decision):
//   const change = await db.withTransaction(async (client) => {
//     const c = await applyStatusChange({ orderId, toStatus: 'in_repair', changedBy: null, client });
//     await client.query("UPDATE quotes SET decision = 'approved', decided_at = NOW() WHERE order_id = $1", [orderId]);
//     return c;
//   });
//   await publishOrderEvent(change);
// =====================================================================
const db = require('./db');
const { assertTransition } = require('./statusRules');
const { notFound, badRequest } = require('./errors');

async function changeInsideTransaction(client, { orderId, toStatus, changedBy }) {
  // 1. Lock the row until COMMIT: a second request for the same order waits here.
  const found = await client.query(
    'SELECT id, status FROM repair_orders WHERE id = $1 FOR UPDATE',
    [orderId],
  );
  if (found.rows.length === 0) throw notFound('Order not found.');
  const fromStatus = found.rows[0].status;

  // 2. The shared workflow rules decide (throws 400 INVALID_TRANSITION / VALIDATION_ERROR).
  assertTransition(fromStatus, toStatus);

  // 3. Update the order. collected_at is set only when it becomes "collected".
  const updated = await client.query(
    `UPDATE repair_orders
        SET status = $2,
            collected_at = CASE WHEN $3 THEN NOW() ELSE collected_at END
      WHERE id = $1
      RETURNING *`,
    [orderId, toStatus, toStatus === 'collected'],
  );

  // 4. History row (same NOW() as the update — one transaction, one timestamp).
  const history = await client.query(
    `INSERT INTO status_history (order_id, changed_by, from_status, to_status)
     VALUES ($1, $2, $3, $4)
     RETURNING changed_at`,
    [orderId, changedBy, fromStatus, toStatus],
  );

  return {
    order: updated.rows[0],                 // the updated repair_orders row (snake_case)
    fromStatus,
    toStatus,
    changedAt: history.rows[0].changed_at,
    changedBy,                              // user id, or null = customer
  };
}

/**
 * Change an order's status safely.
 * @param {object} p
 * @param {number} p.orderId
 * @param {string} p.toStatus     one of statusRules.STATUSES
 * @param {number|null} p.changedBy  users.id of the staff member, or null for the customer
 * @param {object} [p.client]     an open transaction client from db.withTransaction — pass it
 *                                to do more work in the same transaction
 * @returns {Promise<{order, fromStatus, toStatus, changedAt, changedBy}>}
 */
async function applyStatusChange({ orderId, toStatus, changedBy = null, client = null }) {
  if (!Number.isInteger(orderId) || orderId < 1) throw badRequest('Order id must be a positive whole number.', 'id');
  if (changedBy !== null && (!Number.isInteger(changedBy) || changedBy < 1)) {
    throw new Error('applyStatusChange: changedBy must be a user id or null'); // programming error → 500
  }

  const args = { orderId, toStatus, changedBy };
  if (client) return changeInsideTransaction(client, args);
  return db.withTransaction((tx) => changeInsideTransaction(tx, args));
}

module.exports = { applyStatusChange };
