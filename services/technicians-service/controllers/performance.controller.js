
const v = require('../../shared/validate');
const db = require('../../shared/db');
const { forbidden } = require('../../shared/errors');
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

  // Technicians can only access their own performance.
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

module.exports = {
  getAll,
  getOne
};
