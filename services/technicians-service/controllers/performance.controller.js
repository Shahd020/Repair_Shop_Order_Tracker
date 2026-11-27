const v = require('../../shared/validate');
const db = require('../../shared/db');
const { forbidden, badRequest } = require('../../shared/errors');
const performanceService = require('../services/performance.service');

// Admin: retrieve performance for all technicians.
async function getAll(req, res) {
  const performances =
    await performanceService.getAllTechnicianPerformance();

  res.status(200).json({ performances });
}

// Admin or the technician themselves: retrieve individual performance.
async function getOne(req, res) {
  const technicianId = v.id(
    { id: req.params.id },
    'id',
    { label: 'Technician ID' }
  );

  if (!['admin', 'technician'].includes(req.user.role)) {
    throw forbidden('You are not allowed to view technician performance.');
  }

  if (req.user.role === 'technician') {
    const technician = await db.queryOne(
      `SELECT id
       FROM technicians
       WHERE id = $1 AND user_id = $2`,
      [technicianId, req.user.id]
    );

    if (!technician) {
      throw forbidden('You can only view your own performance.');
    }
  }

  const performance =
    await performanceService.getTechnicianPerformance(technicianId);

  res.status(200).json({ performance });
}

// Admin: start technician statistics recalculation.
async function startRecalculation(req, res) {
  const body = req.body;

  if (
    body !== undefined &&
    (
      body === null ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).length > 0
    )
  ) {
    throw badRequest('This endpoint does not accept a request body.');
  }

  try {
    await performanceService.startStatsRecalculation();
  } catch (error) {
    console.error('Stats recalculation invocation failed:', error.message);

    return res.status(503).json({
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Stats recalculation is not available right now.'
      }
    });
  }

  return res.status(202).json({
    status: 'started',
    requestedAt: new Date().toISOString()
  });
}

module.exports = {
  getAll,
  getOne,
  startRecalculation
};
