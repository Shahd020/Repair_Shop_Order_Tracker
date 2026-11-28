import { neon, neonConfig } from "@neondatabase/serverless";
import {
  SESClient,
  SendEmailCommand,
} from "@aws-sdk/client-ses";
import {
  SecretsManagerClient,
  GetSecretValueCommand,
} from "@aws-sdk/client-secrets-manager";
import ws from "ws";

neonConfig.webSocketConstructor = ws;

let sql;
let ses;
let senderEmail;

const STATUS_EMAILS = {
  awaiting_approval: {
    type: "quote_ready",
    subject: "Your repair quote is ready",
    body: (code) =>
      `Your repair quote is ready. You can track your repair order using tracking code ${code}.`,
  },

  ready_for_pickup: {
    type: "ready_for_pickup",
    subject: "Your device is ready for pickup",
    body: (code) =>
      `Your device is ready for pickup. Please visit the repair shop to collect it. Your tracking code is ${code}.`,
  },

  returned_unrepaired: {
    type: "returned_unrepaired",
    subject: "Your device has been returned",
    body: (code) =>
      `Your device has been returned unrepaired. Your tracking code is ${code}.`,
  },
};

// --------------------------------------------------
// CONFIGURATION
// --------------------------------------------------

async function getConfig() {
  if (process.env.DATABASE_URL && process.env.SES_FROM_EMAIL) {
    return {
      DATABASE_URL: process.env.DATABASE_URL,
      SES_FROM_EMAIL: process.env.SES_FROM_EMAIL,
    };
  }

  const secretsClient = new SecretsManagerClient({
    region: process.env.AWS_REGION || "us-east-1",
    endpoint: process.env.AWS_ENDPOINT_URL || undefined,
  });

  const result = await secretsClient.send(
    new GetSecretValueCommand({
      SecretId: "repair-shop/config",
    })
  );

  if (!result.SecretString) {
    throw new Error("Secrets Manager returned an empty secret");
  }

  return JSON.parse(result.SecretString);
}

async function initialize() {
  if (sql && ses) {
    return;
  }

  const config = await getConfig();

  if (!config.DATABASE_URL) {
    throw new Error("DATABASE_URL is missing");
  }

  if (!config.SES_FROM_EMAIL) {
    throw new Error("SES_FROM_EMAIL is missing");
  }

  senderEmail = config.SES_FROM_EMAIL;

  sql = neon(config.DATABASE_URL);

  ses = new SESClient({
    region: process.env.AWS_REGION || "us-east-1",
    endpoint: process.env.AWS_ENDPOINT_URL || undefined,
  });
}

// --------------------------------------------------
// MESSAGE PARSING
// --------------------------------------------------

function parseMessage(body) {
  const parsed = JSON.parse(body);

  // Direct notification retry message
  if (parsed.notificationId) {
    return {
      notificationId: parsed.notificationId,
    };
  }

  // SNS message delivered through SQS
  if (parsed.Message) {
    return JSON.parse(parsed.Message);
  }

  // Allow direct event payloads as well
  return parsed;
}

// --------------------------------------------------
// EMAIL SENDING
// --------------------------------------------------

async function sendNotification(notification) {
  if (!notification.recipient_email) {
    throw new Error("Recipient email is missing");
  }

  await ses.send(
    new SendEmailCommand({
      Source: senderEmail,

      Destination: {
        ToAddresses: [notification.recipient_email],
      },

      Message: {
        Subject: {
          Data: notification.subject,
          Charset: "UTF-8",
        },

        Body: {
          Text: {
            Data: notification.body,
            Charset: "UTF-8",
          },
        },
      },
    })
  );
}

// --------------------------------------------------
// ADMIN RETRY PROCESSING
// --------------------------------------------------

async function processRetry(notificationId) {
  const rows = await sql`
    SELECT
      n.id,
      n.order_id,
      n.type,
      n.recipient_email,
      o.tracking_code
    FROM notifications n
    JOIN repair_orders o
      ON o.id = n.order_id
    WHERE n.id = ${notificationId}
      AND n.status = 'queued'
  `;

  if (!rows.length) {
    console.log(
      `Notification ${notificationId} not found or not queued`
    );

    return;
  }

  const notification = rows[0];

  const emailContent = {
    quote_ready: {
      subject: "Your repair quote is ready",
      body: (code) =>
        `Your repair quote is ready. You can track your repair order using tracking code ${code}.`,
    },

    ready_for_pickup: {
      subject: "Your device is ready for pickup",
      body: (code) =>
        `Your device is ready for pickup. Please visit the repair shop to collect it. Your tracking code is ${code}.`,
    },

    returned_unrepaired: {
      subject: "Your device has been returned",
      body: (code) =>
        `Your device has been returned unrepaired. Your tracking code is ${code}.`,
    },
  };

  const content = emailContent[notification.type];

  if (!content) {
    throw new Error(
      `Unsupported notification type: ${notification.type}`
    );
  }

  try {
    await sendNotification({
      recipient_email: notification.recipient_email,
      subject: content.subject,
      body: content.body(notification.tracking_code),
    });

    await sql`
      UPDATE notifications
      SET status = 'sent',
          attempts = attempts + 1,
          last_error = NULL,
          sent_at = NOW()
      WHERE id = ${notificationId}
    `;

    console.log(
      `Retry notification ${notificationId} sent successfully`
    );
  } catch (error) {
    await sql`
      UPDATE notifications
      SET status = 'failed',
          attempts = attempts + 1,
          last_error = ${error.message}
      WHERE id = ${notificationId}
    `;

    throw error;
  }
}

// --------------------------------------------------
// ORDER STATUS EVENT PROCESSING
// --------------------------------------------------

async function processStatusEvent(event) {
  if (event.type !== "ORDER_STATUS_CHANGED") {
    console.log("Ignoring unsupported event type:", event.type);
    return;
  }

  const emailInfo = STATUS_EMAILS[event.toStatus];

  // Some order statuses do not require customer emails
  if (!emailInfo) {
    console.log("No email required for status:", event.toStatus);
    return;
  }

  // Retrieve order and customer email
  const orders = await sql`
    SELECT
      o.id,
      o.tracking_code,
      c.email
    FROM repair_orders o
    JOIN customers c
      ON c.id = o.customer_id
    WHERE o.id = ${event.orderId}
  `;

  if (!orders.length) {
    throw new Error(`Order ${event.orderId} not found`);
  }

  const order = orders[0];

  if (!order.email) {
    throw new Error(
      `Customer email for order ${event.orderId} is missing`
    );
  }

  // Avoid sending an already-sent notification
  // for this order and notification type.
  const existing = await sql`
    SELECT id
    FROM notifications
    WHERE order_id = ${event.orderId}
      AND type = ${emailInfo.type}
      AND status = 'sent'
    LIMIT 1
  `;

  if (existing.length) {
    console.log(
      "Already sent; skipping event:",
      event.eventId
    );

    return;
  }

  // Create notification record
  const inserted = await sql`
    INSERT INTO notifications (
      order_id,
      type,
      recipient_email,
      status,
      attempts
    )
    VALUES (
      ${event.orderId},
      ${emailInfo.type},
      ${order.email},
      'queued',
      0
    )
    RETURNING id
  `;

  const notificationId = inserted[0].id;

  try {
    // Send the email
    await sendNotification({
      recipient_email: order.email,
      subject: emailInfo.subject,
      body: emailInfo.body(order.tracking_code),
    });

    // Mark as sent
    await sql`
      UPDATE notifications
      SET status = 'sent',
          attempts = attempts + 1,
          last_error = NULL,
          sent_at = NOW()
      WHERE id = ${notificationId}
    `;

    console.log(
      `Notification ${notificationId} sent successfully`
    );
  } catch (error) {
    // Mark as failed
    await sql`
      UPDATE notifications
      SET status = 'failed',
          attempts = attempts + 1,
          last_error = ${error.message}
      WHERE id = ${notificationId}
    `;

    throw error;
  }
}

// --------------------------------------------------
// SQS HANDLER
// --------------------------------------------------

export async function handler(event) {
  await initialize();

  const batchItemFailures = [];

  for (const record of event.Records || []) {
    try {
      const message = parseMessage(record.body);

      if (message.notificationId) {
        await processRetry(message.notificationId);
      } else {
        await processStatusEvent(message);
      }
    } catch (error) {
      console.error(
        "Notification processing failed:",
        error.message
      );

      batchItemFailures.push({
        itemIdentifier: record.messageId,
      });
    }
  }

  return {
    batchItemFailures,
  };
}