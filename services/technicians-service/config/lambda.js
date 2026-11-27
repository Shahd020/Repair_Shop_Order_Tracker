const { LambdaClient } = require('@aws-sdk/client-lambda');

const clientConfig = {
  region: process.env.AWS_REGION || 'us-east-1'
};

if (process.env.AWS_ENDPOINT_URL) {
  clientConfig.endpoint = process.env.AWS_ENDPOINT_URL;
  clientConfig.credentials = {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || 'test',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || 'test'
  };
}

const lambdaClient = new LambdaClient(clientConfig);

const statsFunctionName =
  process.env.STATS_FUNCTION_NAME || 'repair-shop-stats-calculator';

module.exports = {
  lambdaClient,
  statsFunctionName
};
