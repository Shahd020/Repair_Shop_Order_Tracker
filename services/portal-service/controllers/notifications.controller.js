
const { badRequest } = require('../../shared/errors');
const notificationsService = require('../services/notifications.service');

// GET /api/notifications?status=failed
async function list(req, res) {
  const status = req.query.status || null;

  if (status !== null && typeof status !== 'string') {
    throw badRequest('Invalid notification status.');
  }

  const notifications = await notificationsService.listNotifications(status);

  res.status(200).json({
    notifications,
  });
}

// POST /api/notifications/:id/attempts
async function retry(req, res) {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    throw badRequest('Invalid notification ID.');
  }

  const result = await notificationsService.retryNotification(id);

  res.status(200).json({
    message: 'Notification queued for retry successfully.',
    notification: result,
  });
}

module.exports = {
  list,
  retry,
};
