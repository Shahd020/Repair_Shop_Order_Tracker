// Service = business rules + database access for repair orders.
const db = require('../../shared/db');
const { generateTrackingCode } = require('./trackingCode');
const { CLOSED_STATUSES } = require('../../shared/statusRules');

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
    isOverdue: new Date(row.due_at) < new Date() && !CLOSED_STATUSES.includes(row.status),
    device: { type: row.device_type, model: row.device_model, serialNumber: row.serial_number },
    issueDescription: row.issue_description,
    initialEstimate: Number(row.initial_estimate),
    customer: {
      id: row.customer_id,
      name: row.customer_name,
      phone: row.customer_phone,
      email: row.customer_email,
    },
    technicianId: row.technician_id,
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

module.exports = { createOrder, toOrder, PRIORITY_DAYS, WARRANTY_DAYS };
