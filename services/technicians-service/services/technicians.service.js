
const db = require('../../shared/db');
const { hashPassword } = require('../../shared/auth');
const { conflict, notFound } = require('../../shared/errors');
const { CLOSED_STATUSES } = require('../../shared/statusRules');

// ============================================================
// 1. CREATE TECHNICIAN
// ============================================================

async function createTechnician(data) {
  // Hash the password before opening the database transaction.
  const passwordHash = await hashPassword(data.password);

  try {
    return await db.withTransaction(async (client) => {
      // Step 1: Create the login account.
      const userResult = await client.query(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, 'technician')
         RETURNING id, name, email, role`,
        [data.name, data.email, passwordHash]
      );

      const user = userResult.rows[0];

      // Step 2: Create the technician profile.
      const technicianResult = await client.query(
        `INSERT INTO technicians
           (user_id, specialization, max_active_jobs)
         VALUES ($1, $2, $3)
         RETURNING id, user_id, specialization,
                   max_active_jobs, is_available`,
        [user.id, data.specialization, data.maxActiveJobs]
      );

      const technician = technicianResult.rows[0];

      return {
        id: technician.id,
        userId: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        specialization: technician.specialization,
        maxActiveJobs: technician.max_active_jobs,
        isAvailable: technician.is_available
      };
    });
  } catch (err) {
    // PostgreSQL 23505 = unique constraint violation.
    if (err.code === '23505') {
      throw conflict('A user with this email already exists.');
    }

    throw err;
  }
}

// ============================================================
// 2. GET ALL TECHNICIANS
// ============================================================

async function getTechnicians() {
  const technicians = await db.query(
    `SELECT
       t.id,
       t.user_id AS "userId",
       u.name,
       u.email,
       u.role,
       t.specialization,
       t.max_active_jobs AS "maxActiveJobs",
       t.is_available AS "isAvailable",
       (
         SELECT COUNT(*)::INTEGER
         FROM repair_orders ro
         WHERE ro.technician_id = t.id
           AND NOT (ro.status = ANY($1::text[]))
       ) AS "activeJobs"
     FROM technicians t
     JOIN users u ON t.user_id = u.id
     ORDER BY t.id ASC`,
    [CLOSED_STATUSES]
  );

  return technicians;
}

// ============================================================
// 3. UPDATE TECHNICIAN AVAILABILITY
// ============================================================

async function updateAvailability(technicianId, isAvailable) {
  return db.withTransaction(async (client) => {

    // Making a technician available requires no reassignment.
    if (isAvailable) {
      const result = await client.query(
        `UPDATE technicians
         SET is_available = TRUE
         WHERE id = $1
         RETURNING id, is_available`,
        [technicianId]
      );

      if (!result.rows[0]) {
        throw notFound('Technician not found.');
      }

      return {
        technicianId: result.rows[0].id,
        isAvailable: true,
        reassignedOrders: [],
        unassignedOrders: []
      };
    }

    // Step 1: Lock the technician's open orders.
    const ordersResult = await client.query(
      `SELECT id, device_type, status
       FROM repair_orders
       WHERE technician_id = $1
         AND NOT (status = ANY($2::text[]))
       ORDER BY id ASC
       FOR UPDATE`,
      [technicianId, CLOSED_STATUSES]
    );

    const orders = ordersResult.rows;

    // Step 2: Lock technician rows in a consistent order.
    const techniciansResult = await client.query(
      `SELECT id, specialization, max_active_jobs, is_available
       FROM technicians
       ORDER BY id ASC
       FOR UPDATE`
    );

    const technicians = techniciansResult.rows;

    const currentTechnician = technicians.find(
      (technician) => technician.id === technicianId
    );

    if (!currentTechnician) {
      throw notFound('Technician not found.');
    }

    // Step 3: Mark the original technician unavailable.
    await client.query(
      `UPDATE technicians
       SET is_available = FALSE
       WHERE id = $1`,
      [technicianId]
    );

    const reassignedOrders = [];
    const unassignedOrders = [];

    // Step 4: Process every open order.
    for (const order of orders) {
      const candidates = technicians.filter(
        (technician) =>
          technician.id !== technicianId &&
          technician.specialization === order.device_type &&
          technician.is_available === true
      );

      let bestCandidate = null;
      let lowestActiveJobs = Infinity;

      // Step 5: Find the eligible technician with the fewest jobs.
      for (const candidate of candidates) {
        const countResult = await client.query(
          `SELECT COUNT(*)::INTEGER AS "activeJobs"
           FROM repair_orders
           WHERE technician_id = $1
             AND NOT (status = ANY($2::text[]))`,
          [candidate.id, CLOSED_STATUSES]
        );

        const activeJobs = countResult.rows[0].activeJobs;

        if (
          activeJobs < candidate.max_active_jobs &&
          activeJobs < lowestActiveJobs
        ) {
          bestCandidate = candidate;
          lowestActiveJobs = activeJobs;
        }
      }

      // Step 6: Assign to the best replacement.
      if (bestCandidate) {
        await client.query(
          `UPDATE repair_orders
           SET technician_id = $1
           WHERE id = $2`,
          [bestCandidate.id, order.id]
        );

        reassignedOrders.push({
          orderId: order.id,
          technicianId: bestCandidate.id
        });
      } else {
        // No suitable replacement: leave the order unassigned.
        await client.query(
          `UPDATE repair_orders
           SET technician_id = NULL
           WHERE id = $1`,
          [order.id]
        );

        unassignedOrders.push(order.id);
      }
    }

    return {
      technicianId,
      isAvailable: false,
      reassignedOrders,
      unassignedOrders
    };
  });
}

// ============================================================
// 4. GET TECHNICIAN JOBS
// ============================================================

async function getTechnicianJobs(technicianId) {
  // Step 1: Check that the technician exists.
  const technician = await db.query(
    `SELECT id, user_id
     FROM technicians
     WHERE id = $1`,
    [technicianId]
  );

  if (technician.length === 0) {
    throw notFound('Technician not found.');
  }

  // Step 2: Retrieve active repair orders.
  const jobs = await db.query(
    `SELECT
       id AS "orderId",
       tracking_code AS "trackingCode",
       customer_id AS "customerId",
       device_type AS "deviceType",
       device_model AS "deviceModel",
       issue_description AS "issueDescription",
       priority,
       status,
       due_at AS "dueAt",
       created_at AS "createdAt",
       CASE
         WHEN due_at < NOW() THEN TRUE
         ELSE FALSE
       END AS "isOverdue"
     FROM repair_orders
     WHERE technician_id = $1
       AND NOT (status = ANY($2::text[]))
     ORDER BY
       CASE WHEN due_at < NOW() THEN 0 ELSE 1 END ASC,
       CASE priority
         WHEN 'High' THEN 1
         WHEN 'Medium' THEN 2
         WHEN 'Low' THEN 3
       END ASC,
       due_at ASC`,
    [technicianId, CLOSED_STATUSES]
  );

  return {
    technicianId,
    totalActiveJobs: jobs.length,
    jobs
  };
}

// ============================================================
// EXPORT FUNCTIONS
// ============================================================

module.exports = {
  createTechnician,
  getTechnicians,
  updateAvailability,
  getTechnicianJobs
};
