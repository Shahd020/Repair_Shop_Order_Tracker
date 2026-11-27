// AWS Lambda entry point (Lab 7 pattern): the same Express app as server.js, wrapped by
// serverless-http. Handler: <service>/lambda.handler (the zip keeps shared/ next to it).
// The app is required AFTER loadConfig() so every module sees the values from
// Secrets Manager, even ones read when the module is first loaded.
const serverless = require('serverless-http');
const { loadConfig } = require('../shared/secrets');

let handler = null;

module.exports.handler = async (event, context) => {
  await loadConfig();
  if (!handler) handler = serverless(require('./app'));
  return handler(event, context);
};
