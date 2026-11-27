
const { neon } = require('@neondatabase/serverless');

const {
  DynamoDBClient
} = require('@aws-sdk/client-dynamodb');

const {
  DynamoDBDocumentClient,
  PutCommand
} = require('@aws-sdk/lib-dynamodb');

const {
  SecretsManagerClient,
  GetSecretValueCommand
} = require('@aws-sdk/client-secrets-manager');

const path = require('node:path');

// Load the project .env when running locally.
// On AWS, DATABASE_URL will be loaded from Secrets Manager instead.
if (!process.env.SECRETS_ID) {
  require('dotenv').config({
    path: path.resolve(__dirname, '../../.env')
  });
}

const region = process.env.AWS_REGION || 'us-east-1';
const endpoint = process.env.AWS_ENDPOINT_URL;

const clientConfig = {
  region
};

if (endpoint) {
  clientConfig.endpoint = endpoint;
}

if (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
  clientConfig.credentials = {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
  };
}

const dynamoClient = new DynamoDBClient(clientConfig);

const docClient = DynamoDBDocumentClient.from(dynamoClient, {
  marshallOptions: {
    removeUndefinedValues: true
  }
});

const secretsClient = new SecretsManagerClient(clientConfig);

const statsTable = process.env.STATS_TABLE || 'technician-stats';

// Retrieve DATABASE_URL from Secrets Manager when deployed.
async function loadDatabaseUrl() {
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL;
  }

  const secretId = process.env.SECRETS_ID;

  if (!secretId) {
    throw new Error(
      'DATABASE_URL is missing. Configure it locally or provide SECRETS_ID.'
    );
  }

  const result = await secretsClient.send(
    new GetSecretValueCommand({
      SecretId: secretId
    })
  );

  if (!result.SecretString) {
    throw new Error('The database secret does not contain a SecretString.');
  }

  let secret;

  try {
    secret = JSON.parse(result.SecretString);
  } catch {
    // Also support a secret containing the raw connection string.
    secret = result.SecretString;
  }

  const databaseUrl =
    typeof secret === 'string'
      ? secret
      : secret.DATABASE_URL || secret.database_url;

  if (!databaseUrl) {
    throw new Error(
      'The database secret must contain a DATABASE_URL field.'
    );
  }

  process.env.DATABASE_URL = databaseUrl;

  return databaseUrl;
}

// Calculate statistics for every technician.
async function calculateStatistics(sql) {
  return sql`
    WITH order_history AS (
      SELECT
        order_id,

        MIN(changed_at) FILTER (
          WHERE to_status = 'received'
        ) AS received_at,

        MIN(changed_at) FILTER (
          WHERE to_status = 'ready_for_pickup'
        ) AS ready_at,

        MIN(changed_at) FILTER (
          WHERE to_status = 'collected'
        ) AS collected_history_at

      FROM status_history
      GROUP BY order_id
    ),

    technician_orders AS (
      SELECT
        ro.id AS order_id,
        ro.technician_id,
        ro.status,
        ro.due_at,

        COALESCE(
          oh.received_at,
          ro.created_at
        ) AS received_at,

        CASE
          WHEN ro.status IN ('ready_for_pickup', 'collected')
          THEN COALESCE(
            oh.ready_at,
            oh.collected_history_at,
            ro.collected_at
          )
          ELSE NULL
        END AS finished_at

      FROM repair_orders ro

      LEFT JOIN order_history oh
        ON oh.order_id = ro.id

      WHERE ro.technician_id IS NOT NULL
    ),

    order_metrics AS (
      SELECT
        technician_id,

        COUNT(*) FILTER (
          WHERE status NOT IN (
            'collected',
            'cancelled',
            'returned_unrepaired'
          )
        ) AS active_jobs,

        COUNT(*) FILTER (
          WHERE status = 'collected'
        ) AS completed_orders,

        ROUND(
          AVG(
            EXTRACT(
              EPOCH FROM (finished_at - received_at)
            ) / 3600.0
          ) FILTER (
            WHERE finished_at IS NOT NULL
              AND received_at IS NOT NULL
          )::numeric,
          1
        ) AS average_turnaround_hours,

        CASE
          WHEN COUNT(*) FILTER (
            WHERE finished_at IS NOT NULL
          ) = 0 THEN 0

          ELSE ROUND(
            100.0 *
            COUNT(*) FILTER (
              WHERE finished_at IS NOT NULL
                AND finished_at <= due_at
            ) /
            COUNT(*) FILTER (
              WHERE finished_at IS NOT NULL
            ),
            1
          )
        END AS on_time_rate

      FROM technician_orders
      GROUP BY technician_id
    ),

    rating_metrics AS (
      SELECT
        technician_id,
        ROUND(AVG(score)::numeric, 1) AS average_rating

      FROM ratings
      GROUP BY technician_id
    )

    SELECT
      t.id AS technician_id,

      COALESCE(om.active_jobs, 0)::integer AS "activeJobs",

      COALESCE(om.completed_orders, 0)::integer AS "completedOrders",

      om.average_turnaround_hours AS "averageTurnaroundHours",

      COALESCE(om.on_time_rate, 0) AS "onTimeRate",

      rm.average_rating AS "averageRating"

    FROM technicians t

    LEFT JOIN order_metrics om
      ON om.technician_id = t.id

    LEFT JOIN rating_metrics rm
      ON rm.technician_id = t.id

    ORDER BY t.id ASC
  `;
}

// Main Lambda handler.
async function handler() {
  const databaseUrl = await loadDatabaseUrl();

  const sql = neon(databaseUrl);

  const technicians = await calculateStatistics(sql);

  const updatedAt = new Date().toISOString();

  // Write one DynamoDB item per technician.
  for (const technician of technicians) {
    await docClient.send(
      new PutCommand({
        TableName: statsTable,

        Item: {
          technician_id: Number(technician.technician_id),

          activeJobs: Number(technician.activeJobs),

          completedOrders: Number(technician.completedOrders),

          averageTurnaroundHours:
            technician.averageTurnaroundHours === null
              ? null
              : Number(technician.averageTurnaroundHours),

          onTimeRate: Number(technician.onTimeRate),

          averageRating:
            technician.averageRating === null
              ? null
              : Number(technician.averageRating),

          lastCalculatedAt: updatedAt
        }
      })
    );
  }

  return {
    technicians: technicians.length,
    updatedAt
  };
}

module.exports = {
  handler,
  calculateStatistics
};
