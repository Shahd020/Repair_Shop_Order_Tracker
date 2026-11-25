const {
  DynamoDBClient,
  UpdateItemCommand,
} = require('@aws-sdk/client-dynamodb');

const client = new DynamoDBClient({
  region: process.env.AWS_REGION || 'us-east-1',
  ...(process.env.AWS_ENDPOINT_URL
    ? {
        endpoint: process.env.AWS_ENDPOINT_URL,
        credentials: {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID || 'test',
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || 'test',
        },
      }
    : {}),
});

const TABLE_NAME = process.env.RATE_LIMIT_TABLE || 'rate-limits';
const MAX_REQUESTS = 5;

// Allow up to 5 requests per IP per minute.
async function checkRateLimit(ip, route) {
  const now = Math.floor(Date.now() / 1000);
  const minuteWindow = Math.floor(now / 60);

  // A separate key for each IP, route, and minute.
  const key = `${ip}#${route}#${minuteWindow}`;

  const result = await client.send(
    new UpdateItemCommand({
      TableName: TABLE_NAME,
      Key: {
        key: { S: key },
      },
      UpdateExpression: 'ADD #count :one SET #expiresAt = :expiresAt',
      ExpressionAttributeNames: {
        '#count': 'count',
        '#expiresAt': 'expires_at',
      },
      ExpressionAttributeValues: {
        ':one': { N: '1' },
        ':expiresAt': { N: String(now + 120) },
      },
      ReturnValues: 'UPDATED_NEW',
    }),
  );

  const count = Number(result.Attributes.count.N);

  return count <= MAX_REQUESTS;
}

module.exports = { checkRateLimit };