
const db = require('../../shared/db');
const { CLOSED_STATUSES } = require('../../shared/statusRules');
const { notFound, conflict } = require('../../shared/errors');

async function getSuggestion(orderId) {
  // 1. Find the repair order.
  const orders = await db.query(
    `SELECT id, device_type, status, technician_id
     FROM repair_orders
     WHERE id = $1`,
    [orderId]
  );

  const order = orders[0];

  if (!order) {
    throw notFound('Repair order not found.');
  }

  // 2. An already-assigned order must not receive another suggestion.
  if (order.technician_id !== null) {
    throw conflict(
      'This repair order is already assigned.',
      'ORDER_ALREADY_ASSIGNED'
    );
  }

  // 3. A closed order cannot be assigned.
  if (CLOSED_STATUSES.includes(order.status)) {
    throw conflict(
      'A closed repair order cannot be assigned.',
      'ORDER_CLOSED'
    );
  }

  // 4. Find matching technicians and count their active jobs.
  const technicians = await db.query(
    `SELECT
       t.id,
       t.user_id AS "userId",
       u.name,
       t.specialization,
       t.max_active_jobs AS "maxActiveJobs",
       t.is_available AS "isAvailable",
       COUNT(ro.id)::INTEGER AS "activeJobs"
     FROM technicians t
     JOIN users u ON u.id = t.user_id
     LEFT JOIN repair_orders ro
       ON ro.technician_id = t.id
       AND NOT (ro.status = ANY($2::text[]))
     WHERE t.specialization = $1
       AND t.is_available = TRUE
     GROUP BY
       t.id, t.user_id, u.name,
       t.specialization, t.max_active_jobs, t.is_available
     HAVING COUNT(ro.id) < t.max_active_jobs
     ORDER BY COUNT(ro.id) ASC, t.id ASC`,
    [order.device_type, CLOSED_STATUSES]
  );

  if (technicians.length === 0) {
    throw conflict(
      'No available technician has capacity for this repair order.',
      'NO_TECHNICIAN_AVAILABLE'
    );
  }

  return {
    orderId: order.id,
    deviceType: order.device_type,
    suggestedTechnician: technicians[0]
  };
}

async function assignTechnician(orderId, technicianId) {
  return db.withTransaction(async (client) => {
    // 1. Lock the order so it cannot be assigned twice concurrently.
    const orderResult = await client.query(
      `SELECT id, device_type, status, technician_id
       FROM repair_orders
       WHERE id = $1
       FOR UPDATE`,
      [orderId]
    );

    const order = orderResult.rows[0];

    if (!order) {
      throw notFound('Repair order not found.');
    }

    if (order.technician_id !== null) {
      throw conflict(
        'This repair order is already assigned.',
        'ORDER_ALREADY_ASSIGNED'
      );
    }

    if (CLOSED_STATUSES.includes(order.status)) {
      throw conflict(
        'A closed repair order cannot be assigned.',
        'ORDER_CLOSED'
      );
    }

    // 2. Lock the technician while checking availability and capacity.
    const technicianResult = await client.query(
      `SELECT
         t.id,
         t.specialization,
         t.max_active_jobs,
         t.is_available
       FROM technicians t
       WHERE t.id = $1
       FOR UPDATE`,
      [technicianId]
    );

    const technician = technicianResult.rows[0];

    if (!technician) {
      throw notFound('Technician not found.');
    }

    // 3. The technician must specialize in this device type.
    if (technician.specialization !== order.device_type) {
      throw conflict(
        'Technician specialization does not match the repair order.',
        'TECHNICIAN_SPECIALIZATION_MISMATCH'
      );
    }

    // 4. The technician must be available.
    if (!technician.is_available) {
      throw conflict(
        'This technician is currently unavailable.',
        'TECHNICIAN_UNAVAILABLE'
      );
    }

    // 5. Count the technician's current active jobs.
    const countResult = await client.query(
      `SELECT COUNT(*)::INTEGER AS "activeJobs"
       FROM repair_orders
       WHERE technician_id = $1
         AND NOT (status = ANY($2::text[]))`,
      [technicianId, CLOSED_STATUSES]
    );

    const activeJobs = countResult.rows[0].activeJobs;

    if (activeJobs >= technician.max_active_jobs) {
      throw conflict(
        'This technician has reached their active-job limit.',
        'TECHNICIAN_AT_CAPACITY'
      );
    }

    // 6. Assign the technician to the repair order.
    const updateResult = await client.query(
      `UPDATE repair_orders
       SET technician_id = $1
       WHERE id = $2
       RETURNING
         id AS "orderId",
         technician_id AS "technicianId",
         device_type AS "deviceType",
         status`,
      [technicianId, orderId]
    );

    return {
      ...updateResult.rows[0],
      activeJobsAfterAssignment: activeJobs + 1
    };
  });
}

module.exports = {
  getSuggestion,
  assignTechnician
};
