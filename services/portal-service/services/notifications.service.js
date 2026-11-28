const db = require('../../shared/db');
const { notFound, conflict } = require('../../shared/errors');

const {
  SQSClient,
  SendMessageCommand,
} = require('@aws-sdk/client-sqs');

const sqs = new SQSClient({
  region: process.env.AWS_REGION || "us-east-1",
  useQueueUrlAsEndpoint: false,
  ...(process.env.AWS_ENDPOINT_URL
    ? {
        endpoint: process.env.AWS_ENDPOINT_URL,
        credentials: {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID || "test",
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "test",
        },
      }
    : {}),
});

const QUEUE_URL = process.env.NOTIFICATION_QUEUE_URL;

// Get notifications, optionally filtered by status.
async function listNotifications(status = null) {
  return db.query(
    `SELECT
       n.id,
       n.order_id,
       ro.tracking_code,
       n.type,
       n.recipient_email,
       n.status,
       n.attempts,
       n.last_error,
       n.sent_at,
       n.created_at
     FROM notifications n
     JOIN repair_orders ro ON ro.id = n.order_id
     WHERE ($1::text IS NULL OR n.status = $1)
     ORDER BY n.created_at DESC`,
    [status],
  );
}

// Retry a failed notification.
async function retryNotification(id) {
  // Find the notification.
  const notification = await db.queryOne(
    `SELECT id, status
     FROM notifications
     WHERE id = $1`,
    [id],
  );

  if (!notification) {
    throw notFound('Notification not found.');
  }

  // Only failed notifications can be retried.
  if (notification.status !== 'failed') {
    throw conflict('Only failed notifications can be retried.', 'NOT_FAILED');
  }

  // Send the notification ID to SQS.
  await sqs.send(
    new SendMessageCommand({
      QueueUrl: QUEUE_URL,
      MessageBody: JSON.stringify({ notificationId: id }),
    }),
  );

  // Update the notification after SQS accepts the message.
  await db.query(
    `UPDATE notifications
     SET status = 'queued',
         last_error = NULL
     WHERE id = $1
       AND status = 'failed'`,
    [id],
  );

  return { id, status: 'queued' };
}

module.exports = {
  listNotifications,
  retryNotification,
};