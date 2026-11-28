
const { badRequest } = require('../../shared/errors');
const { oneOf } = require('../../shared/validate');
const notificationsService = require('../services/notifications.service');

// Same values as the CHECK on notifications.status in database/schema.sql.
const NOTIFICATION_STATUSES = ['queued', 'sent', 'failed'];

// Database row (snake_case) -> API response (camelCase).
function toNotification(row) {
  return {
    id: row.id,
    orderId: row.order_id,
    trackingCode: row.tracking_code,
    type: row.type,
    recipientEmail: row.recipient_email,
    status: row.status,
    attempts: row.attempts,
    lastError: row.last_error,
    sentAt: row.sent_at,
    createdAt: row.created_at,
  };
}

// GET /api/notifications?status=failed
async function list(req, res) {
  // Optional filter: only queued, sent or failed (anything else -> 400, field "status").
  const status = oneOf(req.query, 'status', NOTIFICATION_STATUSES, {
    label: 'Status',
    required: false,
  }) || null;

  const notifications = await notificationsService.listNotifications(status);

  res.status(200).json({
    notifications: notifications.map(toNotification),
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
