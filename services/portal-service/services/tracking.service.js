const db = require('../../shared/db');
const { isValidTrackingCode } = require('../../shared/trackingCode');
const { applyStatusChange } = require('../../shared/statusChange');
const { publishOrderEvent } = require('../../shared/events');
const { conflict } = require('../../shared/errors');

// Find a repair order using its tracking code and customer's last 4 phone digits.

// Find a repair order using its tracking code and customer's last 4 phone digits.
async function getTrackingOrder(code, phoneLast4) {
  if (!isValidTrackingCode(code)) return null;

  const row = await db.queryOne(
    `SELECT
       ro.id,
       ro.tracking_code,
       ro.status,
       ro.priority,
       ro.device_type,
       ro.device_model,
       ro.created_at,
       ro.due_at
     FROM repair_orders ro
     JOIN customers c ON c.id = ro.customer_id
     WHERE ro.tracking_code = $1
       AND RIGHT(c.phone, 4) = $2`,
    [code, phoneLast4],
  );

  return row || null;
}

// Get the status history of a repair order.
async function getTrackingTimeline(orderId) {
  return db.query(
    `SELECT
       from_status,
       to_status,
       changed_at
     FROM status_history
     WHERE order_id = $1
     ORDER BY changed_at ASC`,
    [orderId],
  );
}

// Get the repair quote of an order.
async function getTrackingQuote(orderId) {
  return db.queryOne(
    `SELECT
       diagnosis,
       parts_cost,
       labour_hours,
       labour_rate,
       tax,
       total,
       exceeds_estimate,
       decision,
       decided_at
     FROM quotes
     WHERE order_id = $1`,
    [orderId],
  );
}

// Get device photos belonging to a repair order.
async function getTrackingPhotos(orderId) {
  return db.query(
    `SELECT
       id,
       s3_key,
       content_type,
       created_at
     FROM device_photos
     WHERE order_id = $1
     ORDER BY created_at ASC`,
    [orderId],
  );
}

// Approve or reject a repair quote.
async function decideTrackingQuote(code, phoneLast4, decision) {
  if (!isValidTrackingCode(code)) return null;

  // Find the order using its tracking code and phone digits.
  const order = await db.queryOne(
    `SELECT
       ro.id,
       ro.status
     FROM repair_orders ro
     JOIN customers c ON c.id = ro.customer_id
     WHERE ro.tracking_code = $1
       AND RIGHT(c.phone, 4) = $2`,
    [code, phoneLast4],
  );

  if (!order) return null;

  // The customer can only decide while the order awaits approval.
  if (order.status !== 'awaiting_approval') {
    throw conflict('This order is not awaiting quote approval.', 'NOT_AWAITING_APPROVAL');
  }

  // Update the order status and quote in one transaction.
  const change = await db.withTransaction(async (client) => {
    const statusChange = await applyStatusChange({
      orderId: order.id,
      toStatus: decision === 'approved' ? 'in_repair' : 'returned_unrepaired',
      changedBy: null,
      client,
    });

    const quote = await client.query(
      `UPDATE quotes
       SET decision = $2,
           decided_at = NOW()
       WHERE order_id = $1
         AND decision = 'pending'
       RETURNING id`,
      [order.id, decision],
    );

    if (quote.rows.length === 0) {
      throw conflict('No pending quote was found for this order.', 'QUOTE_NOT_PENDING');
    }

    return statusChange;
  });

  // Publish the event only after the transaction commits.
  await publishOrderEvent(change);

  return {
    orderId: order.id,
    status: change.toStatus,
    decision,
  };
}

// Submit a customer rating after collecting the device.
async function submitTrackingRating(code, phone, score, comment) {
  if (!isValidTrackingCode(code)) return null;

  // Find the order using its tracking code and phone digits.
  const order = await db.queryOne(
    `SELECT
       ro.id,
       ro.status,
       ro.technician_id
     FROM repair_orders ro
     JOIN customers c ON c.id = ro.customer_id
     WHERE ro.tracking_code = $1
       AND RIGHT(c.phone, 4) = $2`,
    [code, phone],
  );

  if (!order) return null;

  // Ratings are only allowed after the device is collected.
  if (order.status !== 'collected') {
    throw conflict('You can only rate an order after collection.', 'NOT_COLLECTED');
  }

  // Save the rating.
let rating;

try {
  rating = await db.queryOne(
    `INSERT INTO ratings (order_id, technician_id, score, comment)
     VALUES ($1, $2, $3, $4)
     RETURNING id, score, comment, created_at`,
    [order.id, order.technician_id, score, comment],
  );
} catch (error) {
  // PostgreSQL error 23505 means a duplicate value was inserted.
  if (error.code === '23505') {
    throw conflict('This order has already been rated.', 'ALREADY_RATED');
  }

  throw error;
}

  return rating;
}

module.exports = {
  getTrackingOrder,
  getTrackingTimeline,
  getTrackingQuote,
  getTrackingPhotos,
  decideTrackingQuote,
  submitTrackingRating,
};