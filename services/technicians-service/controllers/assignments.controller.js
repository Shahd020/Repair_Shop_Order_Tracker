
const v = require('../../shared/validate');
const assignmentsService = require('../services/assignments.service');

async function getSuggestion(req, res) {
  const orderId = v.id(req.query, 'orderId', {
    label: 'Order ID'
  });

  const suggestion = await assignmentsService.getSuggestion(orderId);

  res.status(200).json({ suggestion });
}

async function assign(req, res) {
  v.allowOnly(req.body, ['technicianId']);

  const technicianId = v.id(req.body, 'technicianId', {
    label: 'Technician ID'
  });

  const orderId = v.id(
    { orderId: req.params.orderId },
    'orderId',
    { label: 'Order ID' }
  );

  const assignment = await assignmentsService.assignTechnician(
    orderId,
    technicianId
  );

  res.status(200).json({ assignment });
}

module.exports = {
  getSuggestion,
  assign
};
