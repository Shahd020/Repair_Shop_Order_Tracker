// Service = business rules + database access for repair orders.
const db = require('../../shared/db');
const { generateTrackingCode } = require('../../shared/trackingCode');
const { CLOSED_STATUSES } = require('../../shared/statusRules');
const { manualNextStatuses, whyNotManual } = require('./transitions');
const { applyStatusChange } = require('../../shared/statusChange');
const { publishOrderEvent } = require('../../shared/events');
const { AppError, notFound, forbidden, conflict, invalidTransition } = require('../../shared/errors');
const { computeQuote } = require('./quoteMath');

// Due date = created + this many days (project spec).
const PRIORITY_DAYS = { High: 2, Medium: 4, Low: 7 };
const WARRANTY_DAYS = 30;
const MAX_CODE_TRIES = 5;

/** Database row (snake_case) → API object (camelCase). Money comes from Neon as a string. */
function toOrder(row) {
  return {
    id: row.id,
    trackingCode: row.tracking_code,
    status: row.status,
    priority: row.priority,
    isWarranty: row.is_warranty,
    // Calculated by the database (one clock) when the query provides it.
    isOverdue: row.is_overdue !== undefined
      ? row.is_overdue
      : new Date(row.due_at) < new Date() && !CLOSED_STATUSES.includes(row.status),
    device: { type: row.device_type, model: row.device_model, serialNumber: row.serial_number },
    issueDescription: row.issue_description,
    initialEstimate: Number(row.initial_estimate),
    customer: {
      id: row.customer_id,
      name: row.customer_name,
      phone: row.customer_phone,
      email: row.customer_email,
    },
    technician: row.technician_id
      ? { id: row.technician_id, name: row.technician_name || null }
      : null,
    dueAt: row.due_at,
    createdAt: row.created_at,
    collectedAt: row.collected_at,
  };
}

/*
 * ONE SQL statement (Postgres runs it atomically: all of it is saved, or none of it).
 * Each "WITH name AS (...)" is a named step that the next steps can use:
 *   existing      – customer with this phone, if any
 *   new_customer  – create the customer ONLY if none exists
 *   customer      – whichever of the two we got
 *   warranty      – same serial collected in the last 30 days?
 *   new_order     – the order itself (due date from priority)
 *   history       – first status_history row: received, by this admin
 * Parameters: $1 phone, $2 name, $3 email, $4 tracking code, $5 device type, $6 model,
 * $7 serial, $8 issue, $9 priority, $10 estimate, $11 due days, $12 warranty days, $13 admin id
 */
const CREATE_ORDER_SQL = `
WITH existing AS (
    SELECT id, name, phone, email FROM customers WHERE phone = $1 ORDER BY id LIMIT 1
),
new_customer AS (
    INSERT INTO customers (name, phone, email)
    SELECT $2, $1, $3
    WHERE NOT EXISTS (SELECT 1 FROM existing)
    RETURNING id, name, phone, email
),
customer AS (
    SELECT * FROM existing
    UNION ALL
    SELECT * FROM new_customer
),
warranty AS (
    SELECT EXISTS (
        SELECT 1 FROM repair_orders
         WHERE serial_number = $7
           AND status = 'collected'
           AND collected_at >= NOW() - make_interval(days => $12)
    ) AS is_warranty
),
new_order AS (
    INSERT INTO repair_orders (
        tracking_code, customer_id, device_type, device_model, serial_number,
        issue_description, priority, status, initial_estimate, is_warranty, due_at
    )
    SELECT $4, customer.id, $5, $6, $7, $8, $9, 'received', $10,
           warranty.is_warranty, NOW() + make_interval(days => $11)
      FROM customer, warranty
    RETURNING *
),
history AS (
    INSERT INTO status_history (order_id, changed_by, from_status, to_status)
    SELECT id, $13, NULL, 'received' FROM new_order
)
SELECT new_order.*,
       customer.name  AS customer_name,
       customer.phone AS customer_phone,
       customer.email AS customer_email
  FROM new_order, customer`;

/**
 * Register a new repair order. input = validated fields from the controller.
 * Returns the created order (camelCase).
 */
async function createOrder(input, adminUserId) {
  for (let attempt = 1; attempt <= MAX_CODE_TRIES; attempt += 1) {
    const trackingCode = generateTrackingCode();
    try {
      const row = await db.queryOne(CREATE_ORDER_SQL, [
        input.customerPhone,
        input.customerName,
        input.customerEmail || null,
        trackingCode,
        input.deviceType,
        input.deviceModel,
        input.serialNumber,
        input.issueDescription,
        input.priority,
        input.initialEstimate,
        PRIORITY_DAYS[input.priority],
        WARRANTY_DAYS,
        adminUserId,
      ]);
      return toOrder(row);
    } catch (err) {
      // 23505 = unique violation. If the random code already exists (very rare), try a new one.
      const codeTaken = err.code === '23505' && String(err.constraint || '').includes('tracking_code');
      if (!codeTaken || attempt === MAX_CODE_TRIES) throw err;
    }
  }
  return null; // not reached
}

// ---------------------------------------------------------------------------
// LIST ORDERS (GET /api/orders)
// ---------------------------------------------------------------------------
const MAX_ROWS = 500; // safety cap so the list can never grow without limit

// $1 is ALWAYS the list of closed statuses (from statusRules.js — never duplicated here).
const OVERDUE_SQL = '(o.due_at < NOW() AND NOT (o.status = ANY($1)))';

// One order row with its customer and technician name — shared by the list and the detail,
// so both always return exactly the same shape.
const ORDER_SELECT = `
    SELECT o.*,
           c.name AS customer_name, c.phone AS customer_phone, c.email AS customer_email,
           u.name AS technician_name,
           ${OVERDUE_SQL} AS is_overdue
      FROM repair_orders o
      JOIN customers c ON c.id = o.customer_id
      LEFT JOIN technicians t ON t.id = o.technician_id
      LEFT JOIN users u ON u.id = t.user_id`;

/** Make % and _ in a search term literal (in LIKE they mean "anything"). */
function escapeLike(text) {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * Turn the validated filters into a WHERE clause + parameter list.
 * Values are NEVER put into the SQL text — only placeholders ($2, $3...) — so user input
 * can't change the query (no SQL injection). Pure function → unit-tested without a database.
 */
function buildListFilters({ status, priority, overdue, search } = {}) {
  const params = [CLOSED_STATUSES];
  const conditions = [];

  if (status) {
    params.push(status);
    conditions.push(`o.status = $${params.length}`);
  }
  if (priority) {
    params.push(priority);
    conditions.push(`o.priority = $${params.length}`);
  }
  if (overdue === true) conditions.push(OVERDUE_SQL);
  if (overdue === false) conditions.push(`NOT ${OVERDUE_SQL}`);
  if (search) {
    params.push(`%${escapeLike(search)}%`);
    const p = `$${params.length}`;
    // ILIKE = case-insensitive; one search box looks in five columns.
    conditions.push(`(o.tracking_code ILIKE ${p} ESCAPE '\\' OR c.name ILIKE ${p} ESCAPE '\\'
      OR c.phone ILIKE ${p} ESCAPE '\\' OR o.serial_number ILIKE ${p} ESCAPE '\\'
      OR o.device_model ILIKE ${p} ESCAPE '\\')`);
  }

  return {
    where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
  };
}

/**
 * List orders matching the filters, plus a summary of ALL orders (for the top bar
 * "23 open · 3 overdue", the 4 summary boxes and the sidebar count — they must not change with the filters).
 * Sorted like the style guide table: open orders first, overdue at the top, then nearest due date.
 */
async function listOrders(filters) {
  const { where, params } = buildListFilters(filters);

  const listSql = `
    ${ORDER_SELECT}
      ${where}
     ORDER BY (o.status = ANY($1)) ASC,
              ${OVERDUE_SQL} DESC,
              o.due_at ASC,
              o.id ASC
     LIMIT ${MAX_ROWS}`;

  const summarySql = `
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE NOT (o.status = ANY($1)))::int AS open,
           count(*) FILTER (WHERE ${OVERDUE_SQL})::int AS overdue,
           count(*) FILTER (WHERE o.status = 'awaiting_approval')::int AS "awaitingApproval",
           count(*) FILTER (WHERE o.status = 'ready_for_pickup')::int AS "readyForPickup"
      FROM repair_orders o`;

  // Both queries at the same time (two HTTPS requests to Neon in parallel).
  const [rows, summary] = await Promise.all([
    db.query(listSql, params),
    db.queryOne(summarySql, [CLOSED_STATUSES]),
  ]);

  return { orders: rows.map(toOrder), summary };
}

// ---------------------------------------------------------------------------
// ONE ORDER WITH HISTORY + QUOTE (GET /api/orders/:id)
// ---------------------------------------------------------------------------
const round2 = (n) => Math.round(n * 100) / 100;

/** status_history row → timeline step. changed_by NULL = the customer (portal decision). */
function toHistoryStep(row) {
  return {
    fromStatus: row.from_status,
    toStatus: row.to_status,
    changedAt: row.changed_at,
    changedBy: row.changed_by ? { id: row.changed_by, name: row.changed_by_name } : null,
  };
}

/** quotes row → quote breakdown (money from Neon is a string → Number). */
function toQuote(row, initialEstimate) {
  const total = Number(row.total);
  const exceedsEstimate = row.exceeds_estimate;
  return {
    diagnosis: row.diagnosis,
    partsCost: Number(row.parts_cost),
    labourHours: Number(row.labour_hours),
    labourRate: Number(row.labour_rate),
    labourCost: round2(Number(row.labour_hours) * Number(row.labour_rate)),
    tax: Number(row.tax),
    total,
    exceedsEstimate,
    // "Exceeds the initial estimate of 1,100.00 EGP by 296.50 EGP" (style guide)
    exceedsBy: exceedsEstimate ? round2(total - initialEstimate) : 0,
    decision: row.decision,
    decidedAt: row.decided_at,
  };
}

/** One order + its timeline (newest first) + its quote, or null if it doesn't exist. */
async function getOrderDetail(id) {
  // Three independent queries at the same time → one round trip of waiting.
  const [orderRow, historyRows, quoteRow] = await Promise.all([
    db.queryOne(`${ORDER_SELECT} WHERE o.id = $2`, [CLOSED_STATUSES, id]),
    db.query(
      `SELECT h.from_status, h.to_status, h.changed_at, h.changed_by, u.name AS changed_by_name
         FROM status_history h
         LEFT JOIN users u ON u.id = h.changed_by
        WHERE h.order_id = $1
        ORDER BY h.changed_at DESC, h.id DESC`,
      [id],
    ),
    db.queryOne('SELECT * FROM quotes WHERE order_id = $1', [id]),
  ]);

  if (!orderRow) return null;

  const order = toOrder(orderRow);
  return {
    ...order,
    statusHistory: historyRows.map(toHistoryStep),
    quote: quoteRow ? toQuote(quoteRow, order.initialEstimate) : null,
    nextStatuses: manualNextStatuses(order.status), // the buttons the detail page may show
  };
}

// ---------------------------------------------------------------------------
// SHARED BY STATUS CHANGE + QUOTE: lock the order and check who may act on it
// ---------------------------------------------------------------------------

/**
 * Read the order and LOCK its row until the transaction ends (a second request for the
 * same order waits). "FOR UPDATE OF o": with a LEFT JOIN only the order row can be locked.
 */
async function lockOrder(client, orderId) {
  const { rows } = await client.query(
    `SELECT o.id, o.status, o.technician_id, o.is_warranty, o.initial_estimate,
            t.user_id AS technician_user_id
       FROM repair_orders o
       LEFT JOIN technicians t ON t.id = o.technician_id
      WHERE o.id = $1
        FOR UPDATE OF o`,
    [orderId],
  );
  if (rows.length === 0) throw notFound('Order not found.');
  return rows[0];
}

/** Admins may act on any order; a technician only on orders assigned to them. */
function assertMayActOn(order, user) {
  if (user.role === 'admin') return;
  if (order.technician_user_id !== user.id) {
    throw forbidden('You can only update orders assigned to you.');
  }
}

// ---------------------------------------------------------------------------
// CHANGE STATUS (PATCH /api/orders/:id/status)
// ---------------------------------------------------------------------------

/**
 * Move an order to `toStatus` with a status button.
 * Only the moves in transitions.js (statusRules minus quote/customer moves) are allowed.
 * Returns the updated order detail + whether the event was published.
 */
async function changeStatus(orderId, toStatus, user) {
  const change = await db.withTransaction(async (client) => {
    const order = await lockOrder(client, orderId);       // 404
    assertMayActOn(order, user);                           // 403
    if (toStatus === 'cancelled' && user.role !== 'admin') {
      throw forbidden('Only an admin can cancel an order.');
    }
    if (!manualNextStatuses(order.status).includes(toStatus)) {
      // A legal move that happens elsewhere gets an explanation; anything else the standard message.
      const reason = whyNotManual(order.status, toStatus);
      if (reason) throw new AppError(400, 'INVALID_TRANSITION', reason);
      throw invalidTransition(order.status, toStatus);
    }
    // Same transaction: statusRules check again, update, status_history row.
    return applyStatusChange({ orderId, toStatus, changedBy: user.id, client });
  });

  // AFTER the commit (never fails the request — see docs/events.md).
  const event = await publishOrderEvent(change);
  const detail = await getOrderDetail(orderId);
  return { ...detail, eventPublished: event.published };
}

// ---------------------------------------------------------------------------
// CREATE QUOTE (POST /api/orders/:id/quote)
// ---------------------------------------------------------------------------

/**
 * Create the quote for an order in `diagnosing` and move it to `awaiting_approval` —
 * quote + status change + history in ONE transaction, then publish the event.
 * input = { diagnosis, partsCost, labourHours }
 */
async function createQuote(orderId, input, user) {
  const change = await db.withTransaction(async (client) => {
    const order = await lockOrder(client, orderId);        // 404
    assertMayActOn(order, user);                            // 403
    if (order.status !== 'diagnosing') {
      throw conflict(
        `A quote can only be created while the order is being diagnosed (it is "${order.status}").`,
        'QUOTE_NOT_ALLOWED',
      );
    }
    const existing = await client.query('SELECT 1 FROM quotes WHERE order_id = $1', [orderId]);
    if (existing.rows.length > 0) {
      throw conflict('This order already has a quote.', 'QUOTE_EXISTS');
    }

    const q = computeQuote({
      partsCost: input.partsCost,
      labourHours: input.labourHours,
      isWarranty: order.is_warranty,                         // warranty → labour free
      initialEstimate: Number(order.initial_estimate),
    });

    await client.query(
      `INSERT INTO quotes (order_id, diagnosis, parts_cost, labour_hours, labour_rate,
                           tax, total, exceeds_estimate, decision)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending')`,
      [orderId, input.diagnosis, q.partsCost, q.labourHours, q.labourRate, q.tax, q.total, q.exceedsEstimate],
    );

    // Same transaction: diagnosing → awaiting_approval (+ status_history).
    return applyStatusChange({ orderId, toStatus: 'awaiting_approval', changedBy: user.id, client });
  });

  const event = await publishOrderEvent(change); // send-notification emails "Your quote is ready"
  const detail = await getOrderDetail(orderId);
  return { ...detail, eventPublished: event.published };
}

module.exports = {
  createOrder, listOrders, getOrderDetail, changeStatus, createQuote,
  buildListFilters, escapeLike, toOrder, toQuote, assertMayActOn,
  PRIORITY_DAYS, WARRANTY_DAYS,
};
