const { InvokeCommand } = require('@aws-sdk/client-lambda');
const {
  lambdaClient,
  statsFunctionName
} = require('../config/lambda');


const db = require('../../shared/db');
const { docClient, statsTable } = require('../config/dynamodb');
const {
  GetCommand,
  ScanCommand
} = require('@aws-sdk/lib-dynamodb');
const { notFound } = require('../../shared/errors');

// Retrieve all technician performance records.

async function getAllTechnicianPerformance() {
  // 1. Get every technician from PostgreSQL.
  const technicians = await db.query(
    `SELECT
       t.id,
       t.user_id AS "userId",
       u.name,
       t.specialization,
       t.max_active_jobs AS "maxActiveJobs",
       t.is_available AS "isAvailable"
     FROM technicians t
     JOIN users u ON t.user_id = u.id
     ORDER BY t.id ASC`
  );

  // 2. Retrieve every DynamoDB page.
  const allStats = [];
  let lastEvaluatedKey;

  do {
    const result = await docClient.send(
      new ScanCommand({
        TableName: statsTable,
        ExclusiveStartKey: lastEvaluatedKey
      })
    );

    allStats.push(...(result.Items || []));
    lastEvaluatedKey = result.LastEvaluatedKey;
  } while (lastEvaluatedKey);

  // 3. Match statistics with technician IDs.
  const statsByTechnicianId = new Map(
    allStats.map((item) => [
      Number(item.technician_id),
      item
    ])
  );

  // 4. Return every technician, including those without statistics.
  return technicians.map((technician) => ({
    ...technician,
    stats: statsByTechnicianId.get(technician.id) || null
  }));
}


// Retrieve one technician's performance record.
async function getTechnicianPerformance(technicianId) {
  // 1. Confirm that the technician exists in PostgreSQL.
  const technician = await db.queryOne(
    `SELECT
       t.id,
       t.user_id AS "userId",
       u.name,
       t.specialization,
       t.max_active_jobs AS "maxActiveJobs",
       t.is_available AS "isAvailable"
     FROM technicians t
     JOIN users u ON t.user_id = u.id
     WHERE t.id = $1`,
    [technicianId]
  );

  if (!technician) {
    throw notFound('Technician not found.');
  }

  // 2. Retrieve the technician's statistics from DynamoDB.
  const statsResult = await docClient.send(
    new GetCommand({
      TableName: statsTable,
      Key: {
        technician_id: technicianId
      }
    })
  );

  return {
    ...technician,
    stats: statsResult.Item || null
  };
}

// Trigger technician statistics recalculation asynchronously.
async function startStatsRecalculation() {
  await lambdaClient.send(
    new InvokeCommand({
      FunctionName: statsFunctionName,
      InvocationType: 'Event'
    })
  );
}

// Export all performance service functions.
module.exports = {
  getAllTechnicianPerformance,
  getTechnicianPerformance,
  startStatsRecalculation
};
